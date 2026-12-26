use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

use vault_server::backup;
use vault_server::config::Config;
use vault_server::db::VaultDb;
use vault_server::routes::{AppState, build_router};
use vault_server::serve::serve;

const VERSION: &str = match option_env!("VAULT_VERSION") {
    Some(v) if !v.is_empty() => v,
    _ => env!("CARGO_PKG_VERSION"),
};

/// How long a stop may take to empty the WAL file, which it does not need to do: the next start
/// does it as well.
const CHECKPOINT_LIMIT: Duration = Duration::from_secs(3);

fn main() {
    let mut args = std::env::args().skip(1);
    if let Some(arg) = args.next() {
        let file = matches!(arg.as_str(), "--backup" | "--restore").then(|| {
            args.next().unwrap_or_else(|| {
                eprintln!("vault-server: {arg} needs a file name, or - (try --help)");
                std::process::exit(2);
            })
        });
        if args.next().is_some() {
            eprintln!("vault-server: unexpected extra arguments (try --help)");
            std::process::exit(2);
        }
        match arg.as_str() {
            "--version" | "-V" => {
                println!("vault-server {VERSION}");
                std::process::exit(0);
            }
            "--help" | "-h" => {
                print_help();
                std::process::exit(0);
            }
            "--healthcheck" => {
                std::process::exit(run_healthcheck());
            }
            "--backup" | "--restore" => {
                std::process::exit(run_copy(&arg, Path::new(&file.unwrap_or_default())));
            }
            unknown => {
                eprintln!("vault-server: unknown argument '{unknown}' (try --help)");
                std::process::exit(2);
            }
        }
    }

    // A fixed number of threads, not one per core: the container may not have more than 64 of
    // all kinds, and the database does one thing at a time anyway.
    let rt = match tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(8)
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("vault-server: failed to build async runtime: {e}");
            std::process::exit(1);
        }
    };

    rt.block_on(run_server());
    // Work that is still going on after its time limit must not hold up the stop. Cutting it
    // off is safe: a save is either whole on the disk or not there.
    rt.shutdown_background();
}

fn print_help() {
    println!(
        "\
vault-server {VERSION}
Zero-knowledge encrypted vault storage server with passphrase-gated operations.

USAGE:
    vault-server [FLAG]

FLAGS:
    -h, --help            Print help information
    -V, --version         Print version information
        --healthcheck     Probe http://<VAULT_BIND>/healthz and exit 0 if healthy
        --backup <file>   Write the vault to a new file (- for standard output)
        --restore <file>  Replace the vault with a backup (- for standard input)
                          Both work while the server runs and use VAULT_DB_PATH

ENVIRONMENT:
    VAULT_BIND                   Bind address (default: 127.0.0.1:8080)
    VAULT_DB_PATH                SQLite database path (default: ./data/vault.db)
    VAULT_MAX_BLOB_BYTES         Max decoded blob bytes, 1024..=67108864 (default: 8388608)
    VAULT_MAX_REVISIONS          Archived revisions to keep, 0..=1000 (default: 20)
    VAULT_CHALLENGE_TTL_SECS     Challenge seed TTL in seconds, 60..=86400 (default: 600)
    VAULT_API_TOKEN              Optional Bearer token (>= 16 chars; required off-loopback)
    VAULT_ALLOW_UNAUTHENTICATED  Set 'true' or '1' to permit non-loopback without token
    VAULT_RATE_LIMIT             Set '0' or 'false' to disable gate lockout (default: true)
    RUST_LOG                     Tracing filter (default: vault_server=info,tower_http=info)"
    );
}

fn run_copy(flag: &str, file: &Path) -> i32 {
    let result = Config::from_env().and_then(|cfg| match flag {
        "--backup" => backup::backup(&cfg.db_path, file).map(|s| format!("Backup written: {s}.")),
        _ => backup::restore(&cfg.db_path, file).map(|s| format!("Backup restored: {s}.")),
    });
    match result {
        Ok(text) => {
            eprintln!("{text}");
            0
        }
        Err(e) => {
            let what = flag.trim_start_matches('-');
            eprintln!("vault-server: {what} failed: {e}.");
            1
        }
    }
}

fn run_healthcheck() -> i32 {
    let bind_raw = std::env::var("VAULT_BIND").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let bind_addr: SocketAddr = match bind_raw.parse() {
        Ok(addr) => addr,
        Err(_) => return 1,
    };
    let probe_ip = match bind_addr.ip() {
        IpAddr::V4(ip) if ip.is_unspecified() => IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(ip) if ip.is_unspecified() => IpAddr::V6(Ipv6Addr::LOCALHOST),
        other => other,
    };
    let target = SocketAddr::new(probe_ip, bind_addr.port());
    let timeout = Duration::from_secs(2);

    let mut stream = match TcpStream::connect_timeout(&target, timeout) {
        Ok(s) => s,
        Err(_) => return 1,
    };
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));

    let req = b"GET /healthz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n";
    if stream.write_all(req).is_err() {
        return 1;
    }

    let mut buf = [0u8; 256];
    let n = match stream.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return 1,
    };
    let head = &buf[..n];
    if head.starts_with(b"HTTP/1.1 200") || head.starts_with(b"HTTP/1.0 200") {
        0
    } else {
        1
    }
}

async fn run_server() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("vault_server=info,tower_http=info")),
        )
        .init();

    let cfg = match Config::from_env() {
        Ok(c) => c,
        Err(e) => {
            tracing::error!(error = %e, "configuration error");
            std::process::exit(1);
        }
    };

    backup::remove_leftovers(&cfg.db_path);
    let db = match VaultDb::open(
        &cfg.db_path,
        cfg.max_blob_bytes,
        cfg.max_revisions,
        cfg.challenge_ttl_secs,
        cfg.rate_limit_enabled,
    ) {
        Ok(db) => db,
        Err(e) => {
            tracing::error!(error = %e, "failed to open database");
            std::process::exit(1);
        }
    };

    let api_token_configured = cfg.api_token.is_some();
    if !api_token_configured {
        tracing::warn!(
            bind = %cfg.bind_addr,
            "VAULT_API_TOKEN is not configured; backend /v1 API endpoints are unauthenticated"
        );
    }

    let shutdown_db = db.clone();
    let state = AppState {
        db,
        api_token: cfg.api_token.map(Arc::new),
    };
    let app = build_router(state, cfg.max_blob_bytes);

    let listener = match TcpListener::bind(cfg.bind_addr).await {
        Ok(listener) => listener,
        Err(e) => {
            tracing::error!(bind = %cfg.bind_addr, error = %e, "failed to bind TCP listener");
            std::process::exit(1);
        }
    };

    tracing::info!(
        version = VERSION,
        bind = %cfg.bind_addr,
        db = %cfg.db_path.display(),
        rate_limit = cfg.rate_limit_enabled,
        api_token_configured,
        "vault-server listening"
    );

    serve(listener, app, shutdown_signal()).await;

    let checkpoint = tokio::task::spawn_blocking(move || shutdown_db.checkpoint_truncate());
    if tokio::time::timeout(CHECKPOINT_LIMIT, checkpoint)
        .await
        .is_err()
    {
        tracing::warn!("the database is busy; the next start empties its WAL file");
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("shutting down gracefully");
}
