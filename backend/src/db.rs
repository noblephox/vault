use std::path::Path;
use std::sync::{Arc, Mutex};

use chrono::{SecondsFormat, Utc};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;

use crate::error::ApiError;
use crate::gate::{
    KdfParams, MAX_COOLDOWN_SECS, cooldown_for_failures, generate_gate_seed, hash_gate_proof,
    validate_encrypted_blob, validate_gate_seed, validate_salt, verify_gate_proof_hash,
};

const MAX_PENDING_CHALLENGES: i64 = 64;

#[derive(Debug, Clone, Serialize)]
pub struct RevisionSummary {
    pub id: i64,
    pub version: i64,
    pub blob_bytes: usize,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RevisionDetail {
    pub id: i64,
    pub version: i64,
    pub blob_bytes: usize,
    pub created_at: String,
    pub encrypted_blob: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct VaultStatus {
    pub initialized: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kdf_salt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kdf_params: Option<KdfParams>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gate_seed: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blob_bytes: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revisions_count: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChallengeResponse {
    pub gate_seed: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct InitResponse {
    pub version: i64,
    pub created_at: String,
    pub updated_at: String,
    pub blob_bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct UnlockResponse {
    pub version: i64,
    pub kdf_salt: String,
    pub kdf_params: KdfParams,
    pub gate_seed: String,
    pub encrypted_blob: String,
    pub blob_bytes: usize,
    pub created_at: String,
    pub updated_at: String,
    pub revisions: Vec<RevisionSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateResponse {
    pub version: i64,
    pub updated_at: String,
    pub blob_bytes: usize,
    pub revisions: Vec<RevisionSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RekeyResponse {
    pub version: i64,
    pub updated_at: String,
    pub blob_bytes: usize,
    pub gate_seed: String,
    pub revisions: Vec<RevisionSummary>,
}

#[derive(Clone)]
pub struct VaultDb {
    conn: Arc<Mutex<Connection>>,
    max_blob_bytes: usize,
    max_revisions: usize,
    challenge_ttl_secs: i64,
    rate_limit_enabled: bool,
}

impl VaultDb {
    pub fn open(
        path: &Path,
        max_blob_bytes: usize,
        max_revisions: usize,
        challenge_ttl_secs: i64,
        rate_limit_enabled: bool,
    ) -> Result<Self, String> {
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            let existed = parent.exists();
            #[cfg(unix)]
            {
                use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
                if !existed {
                    std::fs::DirBuilder::new()
                        .recursive(true)
                        .mode(0o700)
                        .create(parent)
                        .map_err(|e| {
                            format!("failed to create db directory {}: {e}", parent.display())
                        })?;
                    std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700))
                        .map_err(|e| {
                            format!("failed to set permissions on {}: {e}", parent.display())
                        })?;
                }
            }
            #[cfg(not(unix))]
            {
                if !existed {
                    std::fs::create_dir_all(parent).map_err(|e| {
                        format!("failed to create db directory {}: {e}", parent.display())
                    })?;
                }
            }
        }

        // Pre-create DB file with mode 0600 on Unix to eliminate any 0644 TOCTOU window.
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            match std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(path)
            {
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(e) => {
                    return Err(format!(
                        "failed to pre-create sqlite db {}: {e}",
                        path.display()
                    ));
                }
            }
            tighten_file_mode_0600(path, false)?;
        }

        let conn = Connection::open(path)
            .map_err(|e| format!("failed to open sqlite db {}: {e}", path.display()))?;

        conn.execute_batch(
            r#"
            PRAGMA busy_timeout = 5000;
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = FULL;
            PRAGMA foreign_keys = ON;
            PRAGMA secure_delete = ON;
            PRAGMA temp_store = MEMORY;

            CREATE TABLE IF NOT EXISTS vault_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                version INTEGER NOT NULL,
                kdf_salt TEXT NOT NULL,
                kdf_params_json TEXT NOT NULL,
                gate_seed TEXT NOT NULL,
                gate_proof_hash BLOB NOT NULL,
                encrypted_blob TEXT NOT NULL,
                blob_bytes INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS vault_revisions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version INTEGER NOT NULL,
                encrypted_blob TEXT NOT NULL,
                blob_bytes INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pending_challenges (
                seed TEXT PRIMARY KEY,
                expires_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS gate_rate_limit (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                consecutive_failures INTEGER NOT NULL DEFAULT 0,
                locked_until INTEGER NOT NULL DEFAULT 0
            );

            INSERT OR IGNORE INTO gate_rate_limit (id, consecutive_failures, locked_until)
            VALUES (1, 0, 0);
            "#,
        )
        .map_err(|e| format!("failed to initialize sqlite schema: {e}"))?;

        #[cfg(unix)]
        {
            tighten_file_mode_0600(path, false)?;
            for suffix in ["-wal", "-shm"] {
                let mut sidecar = path.as_os_str().to_os_string();
                sidecar.push(suffix);
                let sidecar_path = std::path::PathBuf::from(sidecar);
                if sidecar_path.exists() {
                    tighten_file_mode_0600(&sidecar_path, true)?;
                }
            }
        }

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            max_blob_bytes,
            max_revisions,
            challenge_ttl_secs,
            rate_limit_enabled,
        })
    }

    pub fn checkpoint_truncate(&self) {
        match self.lock_conn() {
            Ok(conn) => {
                if let Err(e) = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);") {
                    tracing::warn!(error = %e, "failed to checkpoint SQLite WAL on shutdown");
                }
            }
            Err(e) => {
                tracing::warn!(error = ?e, "failed to lock SQLite connection for shutdown checkpoint");
            }
        }
    }

    pub fn health_check(&self) -> Result<(), ApiError> {
        let conn = self.lock_conn()?;
        let _: i64 = conn.query_row("SELECT 1", [], |row| row.get(0))?;
        Ok(())
    }

    pub fn status(&self) -> Result<VaultStatus, ApiError> {
        let conn = self.lock_conn()?;
        let row = conn
            .query_row(
                "SELECT version, kdf_salt, kdf_params_json, gate_seed, blob_bytes, created_at, updated_at
                 FROM vault_state WHERE id = 1",
                [],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, i64>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                    ))
                },
            )
            .optional()?;

        let Some((
            version,
            kdf_salt,
            kdf_params_json,
            gate_seed,
            blob_bytes,
            created_at,
            updated_at,
        )) = row
        else {
            return Ok(VaultStatus {
                initialized: false,
                version: None,
                kdf_salt: None,
                kdf_params: None,
                gate_seed: None,
                blob_bytes: None,
                revisions_count: None,
                created_at: None,
                updated_at: None,
            });
        };

        let kdf_params: KdfParams = serde_json::from_str(&kdf_params_json)
            .map_err(|e| ApiError::Internal(format!("corrupted kdf_params_json: {e}")))?;

        let revisions_count: i64 =
            conn.query_row("SELECT COUNT(*) FROM vault_revisions", [], |r| r.get(0))?;

        Ok(VaultStatus {
            initialized: true,
            version: Some(version),
            kdf_salt: Some(kdf_salt),
            kdf_params: Some(kdf_params),
            gate_seed: Some(gate_seed),
            blob_bytes: Some(blob_bytes.max(0) as usize),
            revisions_count: Some(revisions_count),
            created_at: Some(created_at),
            updated_at: Some(updated_at),
        })
    }

    pub fn issue_challenge(&self) -> Result<ChallengeResponse, ApiError> {
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let now = Utc::now();
        let now_ts = now.timestamp();
        let expires = now + chrono::Duration::seconds(self.challenge_ttl_secs);
        let expires_ts = expires.timestamp();

        // Purge expired challenges first, then refuse new ones at cap without evicting active challenges.
        tx.execute(
            "DELETE FROM pending_challenges WHERE expires_at <= ?1",
            params![now_ts],
        )?;
        let active_count: i64 =
            tx.query_row("SELECT COUNT(*) FROM pending_challenges", [], |r| r.get(0))?;
        if active_count >= MAX_PENDING_CHALLENGES {
            tx.commit()?;
            return Err(ApiError::TooManyRequests {
                detail: "Too many pending challenges; try again shortly.".to_string(),
                retry_after_secs: 5,
            });
        }

        let seed = generate_gate_seed();
        tx.execute(
            "INSERT INTO pending_challenges (seed, expires_at) VALUES (?1, ?2)",
            params![&seed, expires_ts],
        )?;
        tx.commit()?;

        Ok(ChallengeResponse {
            gate_seed: seed,
            expires_at: expires.to_rfc3339_opts(SecondsFormat::Secs, true),
        })
    }

    pub fn init_vault(
        &self,
        gate_seed: &str,
        gate_proof: &str,
        kdf_salt: &str,
        kdf_params: &KdfParams,
        encrypted_blob: &str,
    ) -> Result<InitResponse, ApiError> {
        let gate_seed = validate_gate_seed(gate_seed)?;
        kdf_params.validate()?;
        validate_salt(kdf_salt)?;
        let blob_bytes = validate_encrypted_blob(encrypted_blob, self.max_blob_bytes)?;
        let gate_proof_hash = hash_gate_proof(gate_proof)?;
        let kdf_params_json = serde_json::to_string(kdf_params)
            .map_err(|e| ApiError::Internal(format!("failed to serialize kdf_params: {e}")))?;

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

        let exists: i64 =
            tx.query_row("SELECT COUNT(*) FROM vault_state WHERE id = 1", [], |r| {
                r.get(0)
            })?;
        if exists > 0 {
            return Err(ApiError::Conflict(
                "Vault is already initialized. Unlock or reset with the existing passphrase first."
                    .to_string(),
            ));
        }

        let now = Utc::now();
        let now_ts = now.timestamp();
        let now_iso = now.to_rfc3339_opts(SecondsFormat::Secs, true);

        let challenge_valid: i64 = tx.query_row(
            "SELECT COUNT(*) FROM pending_challenges WHERE seed = ?1 AND expires_at > ?2",
            params![gate_seed, now_ts],
            |r| r.get(0),
        )?;
        if challenge_valid == 0 {
            return Err(ApiError::BadRequest(
                "Invalid or expired server gate seed. Request a fresh challenge and try again."
                    .to_string(),
            ));
        }

        tx.execute(
            "INSERT INTO vault_state
             (id, version, kdf_salt, kdf_params_json, gate_seed, gate_proof_hash, encrypted_blob, blob_bytes, created_at, updated_at)
             VALUES (1, 1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![
                kdf_salt.trim(),
                kdf_params_json,
                gate_seed,
                gate_proof_hash.as_slice(),
                encrypted_blob.trim(),
                blob_bytes as i64,
                &now_iso,
            ],
        )?;

        tx.execute("DELETE FROM pending_challenges", [])?;
        tx.execute(
            "UPDATE gate_rate_limit SET consecutive_failures = 0, locked_until = 0 WHERE id = 1",
            [],
        )?;
        tx.commit()?;

        Ok(InitResponse {
            version: 1,
            created_at: now_iso.clone(),
            updated_at: now_iso,
            blob_bytes,
        })
    }

    pub fn unlock(&self, gate_proof: &str) -> Result<UnlockResponse, ApiError> {
        let candidate_hash = hash_gate_proof(gate_proof)?;

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Err(err) = self.check_rate_limit(&tx) {
            if matches!(err, ApiError::TooManyRequests { .. }) {
                let _ = tx.commit();
            }
            return Err(err);
        }

        // Fetch only gate_proof_hash and scalar metadata before verifying proof.
        let row = tx
            .query_row(
                "SELECT version, kdf_salt, kdf_params_json, gate_seed, gate_proof_hash, blob_bytes, created_at, updated_at
                 FROM vault_state WHERE id = 1",
                [],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, Vec<u8>>(4)?,
                        r.get::<_, i64>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, String>(7)?,
                    ))
                },
            )
            .optional()?;

        let Some((
            version,
            kdf_salt,
            kdf_params_json,
            gate_seed,
            stored_hash,
            blob_bytes,
            created_at,
            updated_at,
        )) = row
        else {
            return Err(ApiError::NotFound(
                "Vault is not initialized yet.".to_string(),
            ));
        };

        let verified = verify_gate_proof_hash(&candidate_hash, &stored_hash)?;
        if !verified {
            let cooldown = self.record_failure(&tx)?;
            tx.commit()?;
            if cooldown > 0 {
                return Err(ApiError::TooManyRequests {
                    detail: format!(
                        "Incorrect passphrase. Too many attempts; retry in {cooldown} seconds."
                    ),
                    retry_after_secs: cooldown,
                });
            }
            return Err(ApiError::Unauthorized(
                "Incorrect passphrase or invalid vault proof.".to_string(),
            ));
        }

        // Fetch encrypted_blob only after gate proof verification succeeds.
        let encrypted_blob: String = tx.query_row(
            "SELECT encrypted_blob FROM vault_state WHERE id = 1",
            [],
            |r| r.get(0),
        )?;

        self.reset_failures(&tx)?;
        let revisions = list_revisions(&tx)?;
        tx.commit()?;

        let kdf_params: KdfParams = serde_json::from_str(&kdf_params_json)
            .map_err(|e| ApiError::Internal(format!("corrupted kdf_params_json: {e}")))?;

        Ok(UnlockResponse {
            version,
            kdf_salt,
            kdf_params,
            gate_seed,
            encrypted_blob,
            blob_bytes: blob_bytes.max(0) as usize,
            created_at,
            updated_at,
            revisions,
        })
    }

    pub fn update_blob(
        &self,
        gate_proof: &str,
        expected_version: i64,
        new_encrypted_blob: &str,
    ) -> Result<UpdateResponse, ApiError> {
        let candidate_hash = hash_gate_proof(gate_proof)?;
        let new_blob_bytes = validate_encrypted_blob(new_encrypted_blob, self.max_blob_bytes)?;

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Err(err) = self.check_rate_limit(&tx) {
            if matches!(err, ApiError::TooManyRequests { .. }) {
                let _ = tx.commit();
            }
            return Err(err);
        }

        // Query only version and gate_proof_hash before verifying proof (avoid reading encrypted_blob).
        let row = tx
            .query_row(
                "SELECT version, gate_proof_hash FROM vault_state WHERE id = 1",
                [],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Vec<u8>>(1)?)),
            )
            .optional()?;

        let Some((current_version, stored_hash)) = row else {
            return Err(ApiError::NotFound(
                "Vault is not initialized yet.".to_string(),
            ));
        };

        if !verify_gate_proof_hash(&candidate_hash, &stored_hash)? {
            let cooldown = self.record_failure(&tx)?;
            tx.commit()?;
            if cooldown > 0 {
                return Err(ApiError::TooManyRequests {
                    detail: format!(
                        "Vault gate check failed. Too many attempts; retry in {cooldown} seconds."
                    ),
                    retry_after_secs: cooldown,
                });
            }
            return Err(ApiError::Unauthorized(
                "Vault gate verification failed.".to_string(),
            ));
        }

        self.reset_failures(&tx)?;

        if current_version != expected_version {
            tx.commit()?;
            return Err(ApiError::Conflict(format!(
                "Vault version conflict: expected v{expected_version}, server is at v{current_version}. Reload the vault before saving."
            )));
        }

        // Archive previous encrypted blob directly inside SQLite only after gate + version pass.
        if self.max_revisions > 0 {
            tx.execute(
                "INSERT INTO vault_revisions (version, encrypted_blob, blob_bytes, created_at)
                 SELECT version, encrypted_blob, blob_bytes, updated_at
                 FROM vault_state WHERE id = 1",
                [],
            )?;
            tx.execute(
                "DELETE FROM vault_revisions WHERE id NOT IN (
                    SELECT id FROM vault_revisions ORDER BY id DESC LIMIT ?1
                )",
                params![self.max_revisions as i64],
            )?;
        }

        let next_version = current_version + 1;
        let now_iso = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);

        tx.execute(
            "UPDATE vault_state
             SET version = ?1, encrypted_blob = ?2, blob_bytes = ?3, updated_at = ?4
             WHERE id = 1",
            params![
                next_version,
                new_encrypted_blob.trim(),
                new_blob_bytes as i64,
                &now_iso,
            ],
        )?;

        let revisions = list_revisions(&tx)?;
        tx.commit()?;

        Ok(UpdateResponse {
            version: next_version,
            updated_at: now_iso,
            blob_bytes: new_blob_bytes,
            revisions,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn rekey_vault(
        &self,
        current_gate_proof: &str,
        expected_version: i64,
        new_gate_seed: &str,
        new_gate_proof: &str,
        new_kdf_salt: &str,
        new_kdf_params: &KdfParams,
        new_encrypted_blob: &str,
    ) -> Result<RekeyResponse, ApiError> {
        let current_candidate_hash = hash_gate_proof(current_gate_proof)?;
        let new_gate_seed = validate_gate_seed(new_gate_seed)?;
        new_kdf_params.validate()?;
        validate_salt(new_kdf_salt)?;
        let new_blob_bytes = validate_encrypted_blob(new_encrypted_blob, self.max_blob_bytes)?;
        let new_proof_hash = hash_gate_proof(new_gate_proof)?;
        let new_kdf_params_json = serde_json::to_string(new_kdf_params)
            .map_err(|e| ApiError::Internal(format!("failed to serialize kdf_params: {e}")))?;

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Err(err) = self.check_rate_limit(&tx) {
            if matches!(err, ApiError::TooManyRequests { .. }) {
                let _ = tx.commit();
            }
            return Err(err);
        }

        let row = tx
            .query_row(
                "SELECT version, gate_proof_hash FROM vault_state WHERE id = 1",
                [],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Vec<u8>>(1)?)),
            )
            .optional()?;

        let Some((current_version, stored_hash)) = row else {
            return Err(ApiError::NotFound(
                "Vault is not initialized yet.".to_string(),
            ));
        };

        if !verify_gate_proof_hash(&current_candidate_hash, &stored_hash)? {
            let cooldown = self.record_failure(&tx)?;
            tx.commit()?;
            if cooldown > 0 {
                return Err(ApiError::TooManyRequests {
                    detail: format!(
                        "Current passphrase verification failed. Retry in {cooldown} seconds."
                    ),
                    retry_after_secs: cooldown,
                });
            }
            return Err(ApiError::Unauthorized(
                "Current passphrase verification failed.".to_string(),
            ));
        }

        self.reset_failures(&tx)?;

        if current_version != expected_version {
            tx.commit()?;
            return Err(ApiError::Conflict(format!(
                "Vault version conflict: expected v{expected_version}, server is at v{current_version}."
            )));
        }

        let now = Utc::now();
        let now_ts = now.timestamp();
        let now_iso = now.to_rfc3339_opts(SecondsFormat::Secs, true);

        let challenge_valid: i64 = tx.query_row(
            "SELECT COUNT(*) FROM pending_challenges WHERE seed = ?1 AND expires_at > ?2",
            params![new_gate_seed, now_ts],
            |r| r.get(0),
        )?;
        if challenge_valid == 0 {
            tx.commit()?;
            return Err(ApiError::BadRequest(
                "Invalid or expired server gate seed for rekey.".to_string(),
            ));
        }

        let next_version = current_version + 1;
        tx.execute(
            "UPDATE vault_state
             SET version = ?1, kdf_salt = ?2, kdf_params_json = ?3, gate_seed = ?4,
                 gate_proof_hash = ?5, encrypted_blob = ?6, blob_bytes = ?7, updated_at = ?8
             WHERE id = 1",
            params![
                next_version,
                new_kdf_salt.trim(),
                new_kdf_params_json,
                new_gate_seed,
                new_proof_hash.as_slice(),
                new_encrypted_blob.trim(),
                new_blob_bytes as i64,
                &now_iso,
            ],
        )?;

        // Revisions encrypted with the old passphrase can no longer be decrypted with the new key.
        tx.execute("DELETE FROM vault_revisions", [])?;
        tx.execute("DELETE FROM pending_challenges", [])?;
        tx.commit()?;

        Ok(RekeyResponse {
            version: next_version,
            updated_at: now_iso,
            blob_bytes: new_blob_bytes,
            gate_seed: new_gate_seed.to_string(),
            revisions: Vec::new(),
        })
    }

    pub fn reset_vault(&self, gate_proof: &str, confirm: &str) -> Result<(), ApiError> {
        if confirm != "RESET_VAULT" {
            return Err(ApiError::BadRequest(
                "Reset confirmation token must be 'RESET_VAULT'.".to_string(),
            ));
        }
        let candidate_hash = hash_gate_proof(gate_proof)?;

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Err(err) = self.check_rate_limit(&tx) {
            if matches!(err, ApiError::TooManyRequests { .. }) {
                let _ = tx.commit();
            }
            return Err(err);
        }

        let stored_hash: Option<Vec<u8>> = tx
            .query_row(
                "SELECT gate_proof_hash FROM vault_state WHERE id = 1",
                [],
                |r| r.get(0),
            )
            .optional()?;

        let Some(stored_hash) = stored_hash else {
            return Err(ApiError::NotFound(
                "Vault is not initialized yet.".to_string(),
            ));
        };

        if !verify_gate_proof_hash(&candidate_hash, &stored_hash)? {
            let cooldown = self.record_failure(&tx)?;
            tx.commit()?;
            if cooldown > 0 {
                return Err(ApiError::TooManyRequests {
                    detail: format!(
                        "Cannot reset vault: passphrase verification failed. Retry in {cooldown} seconds."
                    ),
                    retry_after_secs: cooldown,
                });
            }
            return Err(ApiError::Unauthorized(
                "Cannot reset vault without valid passphrase proof.".to_string(),
            ));
        }

        tx.execute("DELETE FROM vault_state", [])?;
        tx.execute("DELETE FROM vault_revisions", [])?;
        tx.execute("DELETE FROM pending_challenges", [])?;
        self.reset_failures(&tx)?;
        tx.commit()?;
        Ok(())
    }

    pub fn fetch_revision(
        &self,
        revision_id: i64,
        gate_proof: &str,
    ) -> Result<RevisionDetail, ApiError> {
        let candidate_hash = hash_gate_proof(gate_proof)?;

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Err(err) = self.check_rate_limit(&tx) {
            if matches!(err, ApiError::TooManyRequests { .. }) {
                let _ = tx.commit();
            }
            return Err(err);
        }

        let stored_hash: Option<Vec<u8>> = tx
            .query_row(
                "SELECT gate_proof_hash FROM vault_state WHERE id = 1",
                [],
                |r| r.get(0),
            )
            .optional()?;

        let Some(stored_hash) = stored_hash else {
            return Err(ApiError::NotFound(
                "Vault is not initialized yet.".to_string(),
            ));
        };

        if !verify_gate_proof_hash(&candidate_hash, &stored_hash)? {
            let cooldown = self.record_failure(&tx)?;
            tx.commit()?;
            if cooldown > 0 {
                return Err(ApiError::TooManyRequests {
                    detail: format!("Vault gate verification failed. Retry in {cooldown} seconds."),
                    retry_after_secs: cooldown,
                });
            }
            return Err(ApiError::Unauthorized(
                "Vault gate verification failed.".to_string(),
            ));
        }

        self.reset_failures(&tx)?;

        let detail = tx
            .query_row(
                "SELECT id, version, blob_bytes, created_at, encrypted_blob
                 FROM vault_revisions WHERE id = ?1",
                params![revision_id],
                |r| {
                    Ok(RevisionDetail {
                        id: r.get(0)?,
                        version: r.get(1)?,
                        blob_bytes: r.get::<_, i64>(2)?.max(0) as usize,
                        created_at: r.get(3)?,
                        encrypted_blob: r.get(4)?,
                    })
                },
            )
            .optional()?;

        tx.commit()?;

        detail.ok_or_else(|| ApiError::NotFound("Revision not found.".to_string()))
    }

    fn lock_conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>, ApiError> {
        self.conn
            .lock()
            .map_err(|_| ApiError::Internal("sqlite mutex poisoned".to_string()))
    }

    fn check_rate_limit(&self, tx: &rusqlite::Transaction<'_>) -> Result<(), ApiError> {
        if !self.rate_limit_enabled {
            return Ok(());
        }
        let now_ts = Utc::now().timestamp();
        let mut locked_until: i64 = tx.query_row(
            "SELECT locked_until FROM gate_rate_limit WHERE id = 1",
            [],
            |r| r.get(0),
        )?;
        let max_locked_until = now_ts.saturating_add(MAX_COOLDOWN_SECS);
        if locked_until > max_locked_until {
            locked_until = max_locked_until;
            tx.execute(
                "UPDATE gate_rate_limit SET locked_until = ?1 WHERE id = 1",
                params![locked_until],
            )?;
        }
        if locked_until > now_ts {
            let retry_after = locked_until - now_ts;
            return Err(ApiError::TooManyRequests {
                detail: format!("Too many failed attempts. Retry in {retry_after} seconds."),
                retry_after_secs: retry_after,
            });
        }
        Ok(())
    }

    fn record_failure(&self, tx: &rusqlite::Transaction<'_>) -> Result<i64, ApiError> {
        if !self.rate_limit_enabled {
            return Ok(0);
        }
        let failures: u32 = tx.query_row(
            "SELECT consecutive_failures FROM gate_rate_limit WHERE id = 1",
            [],
            |r| r.get(0),
        )?;
        let next_failures = failures.saturating_add(1);
        let cooldown = cooldown_for_failures(next_failures);
        let locked_until = if cooldown > 0 {
            Utc::now().timestamp() + cooldown
        } else {
            0
        };
        tx.execute(
            "UPDATE gate_rate_limit SET consecutive_failures = ?1, locked_until = ?2 WHERE id = 1",
            params![next_failures, locked_until],
        )?;
        Ok(cooldown)
    }

    fn reset_failures(&self, tx: &rusqlite::Transaction<'_>) -> Result<(), ApiError> {
        tx.execute(
            "UPDATE gate_rate_limit SET consecutive_failures = 0, locked_until = 0 WHERE id = 1",
            [],
        )?;
        Ok(())
    }
}

#[cfg(unix)]
fn tighten_file_mode_0600(path: &Path, ignore_not_found: bool) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    match std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)) {
        Ok(()) => Ok(()),
        Err(e) if ignore_not_found && e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!(
            "failed to set 0600 permissions on {}: {e}",
            path.display()
        )),
    }
}

fn list_revisions(tx: &rusqlite::Transaction<'_>) -> Result<Vec<RevisionSummary>, ApiError> {
    let mut stmt = tx.prepare(
        "SELECT id, version, blob_bytes, created_at
         FROM vault_revisions ORDER BY id DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(RevisionSummary {
            id: r.get(0)?,
            version: r.get(1)?,
            blob_bytes: r.get::<_, i64>(2)?.max(0) as usize,
            created_at: r.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}
