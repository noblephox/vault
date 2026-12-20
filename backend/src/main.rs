use std::sync::Arc;

use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

use vault_server::config::Config;
use vault_server::db::VaultDb;
use vault_server::routes::{AppState, build_router};

#[tokio::main]
async fn main() {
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

    let state = AppState {
        db,
        api_token: cfg.api_token.map(Arc::new),
    };
    let app = build_router(state, cfg.max_blob_bytes);

    let listener = TcpListener::bind(cfg.bind_addr)
        .await
        .expect("failed to bind TCP listener");

    tracing::info!(
        bind = %cfg.bind_addr,
        db = %cfg.db_path.display(),
        rate_limit = cfg.rate_limit_enabled,
        "vault-server listening"
    );

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server error");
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
