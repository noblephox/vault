use std::env::VarError;
use std::fmt;
use std::net::SocketAddr;
use std::path::PathBuf;

pub const DEFAULT_MAX_BLOB_BYTES: usize = 8 * 1024 * 1024;
pub const MIN_MAX_BLOB_BYTES: usize = 1024;
pub const MAX_MAX_BLOB_BYTES: usize = 64 * 1024 * 1024;

pub const DEFAULT_MAX_REVISIONS: usize = 20;
pub const MIN_MAX_REVISIONS: usize = 0;
pub const MAX_MAX_REVISIONS: usize = 1000;

pub const DEFAULT_CHALLENGE_TTL_SECS: i64 = 600;
pub const MIN_CHALLENGE_TTL_SECS: i64 = 60;
pub const MAX_CHALLENGE_TTL_SECS: i64 = 86_400;

pub const MIN_API_TOKEN_LEN: usize = 16;

#[derive(Clone)]
pub struct Config {
    pub bind_addr: SocketAddr,
    pub db_path: PathBuf,
    pub max_blob_bytes: usize,
    pub max_revisions: usize,
    pub challenge_ttl_secs: i64,
    pub api_token: Option<String>,
    pub allow_unauthenticated: bool,
    pub rate_limit_enabled: bool,
}

impl fmt::Debug for Config {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Config")
            .field("bind_addr", &self.bind_addr)
            .field("db_path", &self.db_path)
            .field("max_blob_bytes", &self.max_blob_bytes)
            .field("max_revisions", &self.max_revisions)
            .field("challenge_ttl_secs", &self.challenge_ttl_secs)
            .field("api_token", &self.api_token.as_ref().map(|_| "[REDACTED]"))
            .field("allow_unauthenticated", &self.allow_unauthenticated)
            .field("rate_limit_enabled", &self.rate_limit_enabled)
            .finish()
    }
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|key| std::env::var(key))
    }

    pub fn from_lookup<F>(lookup: F) -> Result<Self, String>
    where
        F: Fn(&str) -> Result<String, VarError>,
    {
        let bind_raw = match lookup("VAULT_BIND") {
            Ok(v) => v,
            Err(VarError::NotPresent) => "127.0.0.1:8080".to_string(),
            Err(VarError::NotUnicode(_)) => {
                return Err("VAULT_BIND must be valid UTF-8".to_string());
            }
        };
        let bind_addr: SocketAddr = bind_raw
            .parse()
            .map_err(|err| format!("invalid VAULT_BIND '{bind_raw}': {err}"))?;

        let db_path = match lookup("VAULT_DB_PATH") {
            Ok(v) => {
                if v.trim().is_empty() {
                    return Err("VAULT_DB_PATH cannot be empty".to_string());
                }
                PathBuf::from(v)
            }
            Err(VarError::NotPresent) => PathBuf::from("./data/vault.db"),
            Err(VarError::NotUnicode(_)) => {
                return Err("VAULT_DB_PATH must be valid UTF-8".to_string());
            }
        };

        let max_blob_bytes = parse_bounded_usize(
            &lookup,
            "VAULT_MAX_BLOB_BYTES",
            DEFAULT_MAX_BLOB_BYTES,
            MIN_MAX_BLOB_BYTES,
            MAX_MAX_BLOB_BYTES,
        )?;

        let max_revisions = parse_bounded_usize(
            &lookup,
            "VAULT_MAX_REVISIONS",
            DEFAULT_MAX_REVISIONS,
            MIN_MAX_REVISIONS,
            MAX_MAX_REVISIONS,
        )?;

        let challenge_ttl_secs = parse_bounded_i64(
            &lookup,
            "VAULT_CHALLENGE_TTL_SECS",
            DEFAULT_CHALLENGE_TTL_SECS,
            MIN_CHALLENGE_TTL_SECS,
            MAX_CHALLENGE_TTL_SECS,
        )?;

        let api_token = match lookup("VAULT_API_TOKEN") {
            Ok(raw) => {
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    return Err(
                        "VAULT_API_TOKEN is set but empty; unset it or provide a token of at least 16 characters"
                            .to_string(),
                    );
                }
                if trimmed.len() < MIN_API_TOKEN_LEN {
                    return Err(format!(
                        "VAULT_API_TOKEN must be at least {MIN_API_TOKEN_LEN} characters long"
                    ));
                }
                Some(trimmed.to_string())
            }
            Err(VarError::NotPresent) => None,
            Err(VarError::NotUnicode(_)) => {
                return Err("VAULT_API_TOKEN must be valid UTF-8".to_string());
            }
        };

        let allow_unauthenticated = match lookup("VAULT_ALLOW_UNAUTHENTICATED") {
            Ok(v) => {
                let trimmed = v.trim();
                trimmed.eq_ignore_ascii_case("true") || trimmed == "1"
            }
            Err(VarError::NotPresent) => false,
            Err(VarError::NotUnicode(_)) => {
                return Err("VAULT_ALLOW_UNAUTHENTICATED must be valid UTF-8".to_string());
            }
        };

        let rate_limit_enabled = match lookup("VAULT_RATE_LIMIT") {
            Ok(v) => v != "0" && !v.eq_ignore_ascii_case("false"),
            Err(VarError::NotPresent) => true,
            Err(VarError::NotUnicode(_)) => {
                return Err("VAULT_RATE_LIMIT must be valid UTF-8".to_string());
            }
        };

        if !bind_addr.ip().is_loopback() && api_token.is_none() && !allow_unauthenticated {
            return Err(
                "VAULT_API_TOKEN is required when binding a non-loopback address (set VAULT_ALLOW_UNAUTHENTICATED=true to override)"
                    .to_string(),
            );
        }

        Ok(Self {
            bind_addr,
            db_path,
            max_blob_bytes,
            max_revisions,
            challenge_ttl_secs,
            api_token,
            allow_unauthenticated,
            rate_limit_enabled,
        })
    }
}

fn parse_bounded_usize<F>(
    lookup: &F,
    name: &str,
    default: usize,
    min: usize,
    max: usize,
) -> Result<usize, String>
where
    F: Fn(&str) -> Result<String, VarError>,
{
    match lookup(name) {
        Ok(raw) => {
            let trimmed = raw.trim();
            let val: usize = trimmed
                .parse()
                .map_err(|err| format!("invalid {name} '{raw}': {err}"))?;
            if !(min..=max).contains(&val) {
                return Err(format!(
                    "{name} must be between {min} and {max} (got {val})"
                ));
            }
            Ok(val)
        }
        Err(VarError::NotPresent) => Ok(default),
        Err(VarError::NotUnicode(_)) => Err(format!("{name} must be valid UTF-8")),
    }
}

fn parse_bounded_i64<F>(
    lookup: &F,
    name: &str,
    default: i64,
    min: i64,
    max: i64,
) -> Result<i64, String>
where
    F: Fn(&str) -> Result<String, VarError>,
{
    match lookup(name) {
        Ok(raw) => {
            let trimmed = raw.trim();
            let val: i64 = trimmed
                .parse()
                .map_err(|err| format!("invalid {name} '{raw}': {err}"))?;
            if !(min..=max).contains(&val) {
                return Err(format!(
                    "{name} must be between {min} and {max} (got {val})"
                ));
            }
            Ok(val)
        }
        Err(VarError::NotPresent) => Ok(default),
        Err(VarError::NotUnicode(_)) => Err(format!("{name} must be valid UTF-8")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn from_pairs(pairs: &[(&str, &str)]) -> Result<Config, String> {
        let map: HashMap<&str, &str> = pairs.iter().copied().collect();
        Config::from_lookup(|k| match map.get(k) {
            Some(v) => Ok((*v).to_string()),
            None => Err(VarError::NotPresent),
        })
    }

    #[test]
    fn defaults_succeed_on_loopback() {
        let cfg = from_pairs(&[]).expect("default config");
        assert_eq!(cfg.bind_addr, "127.0.0.1:8080".parse().unwrap());
        assert_eq!(cfg.max_blob_bytes, DEFAULT_MAX_BLOB_BYTES);
        assert_eq!(cfg.max_revisions, DEFAULT_MAX_REVISIONS);
        assert_eq!(cfg.challenge_ttl_secs, DEFAULT_CHALLENGE_TTL_SECS);
        assert!(cfg.api_token.is_none());
        assert!(!cfg.allow_unauthenticated);
        assert!(cfg.rate_limit_enabled);
    }

    #[test]
    fn debug_redacts_api_token() {
        let secret = "super-secret-vault-token-12345";
        let cfg = from_pairs(&[("VAULT_API_TOKEN", secret)]).expect("valid config");
        let rendered = format!("{cfg:?}");
        assert!(
            !rendered.contains(secret),
            "Debug output leaked raw api_token: {rendered}"
        );
        assert!(
            rendered.contains("[REDACTED]"),
            "Debug output missing [REDACTED]: {rendered}"
        );
    }

    #[test]
    fn fail_closed_on_non_loopback_without_token() {
        let err = from_pairs(&[("VAULT_BIND", "0.0.0.0:8080")]).unwrap_err();
        assert!(err.contains("VAULT_API_TOKEN is required"));

        // Succeeds with token
        let cfg = from_pairs(&[
            ("VAULT_BIND", "0.0.0.0:8080"),
            ("VAULT_API_TOKEN", "0123456789abcdef"),
        ])
        .expect("non-loopback with token");
        assert!(cfg.api_token.is_some());

        // Succeeds with explicit opt-out
        let cfg = from_pairs(&[
            ("VAULT_BIND", "0.0.0.0:8080"),
            ("VAULT_ALLOW_UNAUTHENTICATED", "true"),
        ])
        .expect("non-loopback with allow_unauthenticated=true");
        assert!(cfg.allow_unauthenticated);

        let cfg = from_pairs(&[
            ("VAULT_BIND", "[::]:8080"),
            ("VAULT_ALLOW_UNAUTHENTICATED", "1"),
        ])
        .expect("ipv6 wildcard with allow_unauthenticated=1");
        assert!(cfg.allow_unauthenticated);
    }

    #[test]
    fn rejects_empty_or_short_api_token() {
        assert!(from_pairs(&[("VAULT_API_TOKEN", "")]).is_err());
        assert!(from_pairs(&[("VAULT_API_TOKEN", "   ")]).is_err());
        assert!(from_pairs(&[("VAULT_API_TOKEN", "short-token-15c")]).is_err());
        assert!(from_pairs(&[("VAULT_API_TOKEN", "valid-token-16ch")]).is_ok());
    }

    #[test]
    fn strict_integer_and_range_validation() {
        assert!(from_pairs(&[("VAULT_MAX_BLOB_BYTES", "not-a-num")]).is_err());
        assert!(from_pairs(&[("VAULT_MAX_BLOB_BYTES", "512")]).is_err());
        assert!(from_pairs(&[("VAULT_MAX_BLOB_BYTES", "100000000")]).is_err());
        assert!(from_pairs(&[("VAULT_MAX_BLOB_BYTES", "1024")]).is_ok());

        assert!(from_pairs(&[("VAULT_MAX_REVISIONS", "-1")]).is_err());
        assert!(from_pairs(&[("VAULT_MAX_REVISIONS", "1001")]).is_err());
        assert!(from_pairs(&[("VAULT_MAX_REVISIONS", "0")]).is_ok());
        assert!(from_pairs(&[("VAULT_MAX_REVISIONS", "1000")]).is_ok());

        assert!(from_pairs(&[("VAULT_CHALLENGE_TTL_SECS", "abc")]).is_err());
        assert!(from_pairs(&[("VAULT_CHALLENGE_TTL_SECS", "59")]).is_err());
        assert!(from_pairs(&[("VAULT_CHALLENGE_TTL_SECS", "86401")]).is_err());
        assert!(from_pairs(&[("VAULT_CHALLENGE_TTL_SECS", "60")]).is_ok());
        assert!(from_pairs(&[("VAULT_CHALLENGE_TTL_SECS", "86400")]).is_ok());
    }
}
