use std::net::SocketAddr;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct Config {
    pub bind_addr: SocketAddr,
    pub db_path: PathBuf,
    pub max_blob_bytes: usize,
    pub max_revisions: usize,
    pub challenge_ttl_secs: i64,
    pub api_token: Option<String>,
    pub rate_limit_enabled: bool,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let bind_raw = std::env::var("VAULT_BIND").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
        let bind_addr: SocketAddr = bind_raw
            .parse()
            .map_err(|err| format!("invalid VAULT_BIND '{bind_raw}': {err}"))?;

        let db_path = std::env::var("VAULT_DB_PATH")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./data/vault.db"));

        let max_blob_bytes = std::env::var("VAULT_MAX_BLOB_BYTES")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(8 * 1024 * 1024);

        let max_revisions = std::env::var("VAULT_MAX_REVISIONS")
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(20);

        let challenge_ttl_secs = std::env::var("VAULT_CHALLENGE_TTL_SECS")
            .ok()
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(900);

        let api_token = std::env::var("VAULT_API_TOKEN")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let rate_limit_enabled = std::env::var("VAULT_RATE_LIMIT")
            .map(|v| v != "0" && !v.eq_ignore_ascii_case("false"))
            .unwrap_or(true);

        Ok(Self {
            bind_addr,
            db_path,
            max_blob_bytes,
            max_revisions,
            challenge_ttl_secs,
            api_token,
            rate_limit_enabled,
        })
    }
}
