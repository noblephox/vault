use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use chrono::{SecondsFormat, Utc};
use rusqlite::{
    Connection, ErrorCode, FileControl, MAIN_DB, OptionalExtension, Transaction,
    TransactionBehavior, params,
};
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

/// Wrong proofs in a row, and until when every proof has to wait.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct GateState {
    failures: u32,
    locked_until: i64,
}

const GATE_CLEAR: GateState = GateState {
    failures: 0,
    locked_until: 0,
};

#[derive(Clone)]
pub struct VaultDb {
    conn: Arc<Mutex<Connection>>,
    /// The gate state that could not be written down (a full disk). While set, it
    /// counts instead of the stored one, so guessing stays slow.
    unsaved_gate: Arc<Mutex<Option<GateState>>>,
    /// Old ciphertext may still be in the WAL file and has to be wiped from it.
    wal_wipe_due: Arc<AtomicBool>,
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
        keep_wal_files(&conn).map_err(|e| format!("failed to set up sqlite: {e}"))?;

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
        .map_err(|e| format!("failed to initialize sqlite schema: {}", explain(&e)))?;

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
            unsaved_gate: Arc::new(Mutex::new(None)),
            // The last run may have ended between a passphrase change and its wipe.
            wal_wipe_due: Arc::new(AtomicBool::new(true)),
            max_blob_bytes,
            max_revisions,
            challenge_ttl_secs,
            rate_limit_enabled,
        })
    }

    pub fn checkpoint_truncate(&self) {
        match self.lock_conn() {
            Ok(conn) => {
                if let Err(e) = truncate_wal(&conn) {
                    tracing::warn!(error = %e, "failed to checkpoint SQLite WAL on shutdown");
                }
            }
            Err(e) => {
                tracing::warn!(error = ?e, "failed to lock SQLite connection for shutdown checkpoint");
            }
        }
    }

    /// Empties the WAL file, so that no replaced ciphertext stays in it. If that
    /// fails, the next request tries again; the change itself is already done.
    fn wipe_wal(&self, conn: &Connection) {
        let result = truncate_wal(conn);
        if let Err(e) = &result {
            tracing::warn!(error = %e, "old encrypted data is still in the WAL file; will try again");
        }
        self.wal_wipe_due.store(result.is_err(), Ordering::Relaxed);
    }

    pub fn health_check(&self) -> Result<(), ApiError> {
        let conn = self.lock_conn_to_save()?;
        let _: i64 = conn.query_row("SELECT COUNT(*) FROM vault_state", [], |row| row.get(0))?;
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

        let mut conn = self.lock_conn_to_save()?;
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
        write_gate(&tx, GATE_CLEAR)?;
        tx.commit()?;
        *self.unsaved_gate() = None;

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
            let cooldown = self.record_failure(tx)?;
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

        let revisions = list_revisions(&tx)?;
        self.commit_gate(tx, GATE_CLEAR);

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

        let mut conn = self.lock_conn_to_save()?;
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
            let cooldown = self.record_failure(tx)?;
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

        if current_version != expected_version {
            self.commit_gate(tx, GATE_CLEAR);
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
        }
        tx.execute(
            "DELETE FROM vault_revisions WHERE id NOT IN (
                SELECT id FROM vault_revisions ORDER BY id DESC LIMIT ?1
            )",
            params![self.max_revisions as i64],
        )?;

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
        write_gate(&tx, GATE_CLEAR)?;
        tx.commit()?;
        *self.unsaved_gate() = None;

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

        let mut conn = self.lock_conn_to_save()?;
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
            let cooldown = self.record_failure(tx)?;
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

        if current_version != expected_version {
            self.commit_gate(tx, GATE_CLEAR);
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
            self.commit_gate(tx, GATE_CLEAR);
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
        write_gate(&tx, GATE_CLEAR)?;
        tx.commit()?;
        *self.unsaved_gate() = None;
        self.wipe_wal(&conn);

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

        let mut conn = self.lock_conn_to_save()?;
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
            let cooldown = self.record_failure(tx)?;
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
        write_gate(&tx, GATE_CLEAR)?;
        tx.commit()?;
        *self.unsaved_gate() = None;
        self.wipe_wal(&conn);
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
            let cooldown = self.record_failure(tx)?;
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

        self.commit_gate(tx, GATE_CLEAR);

        detail.ok_or_else(|| ApiError::NotFound("Revision not found.".to_string()))
    }

    fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, ApiError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| ApiError::Internal("sqlite mutex poisoned".to_string()))?;
        if self.wal_wipe_due.load(Ordering::Relaxed) {
            self.wipe_wal(&conn);
        }
        Ok(conn)
    }

    /// For what must not end up in a file that the next start will not find. Reading goes on
    /// without this check: this server may be the last one to have the vault.
    fn lock_conn_to_save(&self) -> Result<MutexGuard<'_, Connection>, ApiError> {
        let conn = self.lock_conn()?;
        // Only a file moved, deleted or replaced by hand counts: a restore writes into the same one.
        #[cfg(unix)]
        {
            let mut moved = 0;
            conn.file_control(Some(MAIN_DB), FileControl::HasMoved(&mut moved))?;
            if moved != 0 {
                return Err(ApiError::DatabaseMoved);
            }
        }
        Ok(conn)
    }

    fn unsaved_gate(&self) -> MutexGuard<'_, Option<GateState>> {
        self.unsaved_gate
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn gate_state(&self, tx: &Transaction<'_>) -> Result<GateState, ApiError> {
        if let Some(state) = *self.unsaved_gate() {
            return Ok(state);
        }
        Ok(tx.query_row(
            "SELECT consecutive_failures, locked_until FROM gate_rate_limit WHERE id = 1",
            [],
            |r| {
                Ok(GateState {
                    failures: r.get(0)?,
                    locked_until: r.get(1)?,
                })
            },
        )?)
    }

    /// Writes the gate state and commits. If the database cannot be written, the
    /// state is kept in memory instead, so the gate never depends on free space.
    fn commit_gate(&self, tx: Transaction<'_>, state: GateState) {
        let result = write_gate(&tx, state).and_then(|()| tx.commit());
        if let Err(e) = &result {
            tracing::error!(error = %e, "could not store the gate state; keeping it in memory");
        }
        *self.unsaved_gate() = result.is_err().then_some(state);
    }

    fn check_rate_limit(&self, tx: &Transaction<'_>) -> Result<(), ApiError> {
        if !self.rate_limit_enabled {
            return Ok(());
        }
        let now_ts = Utc::now().timestamp();
        let mut state = self.gate_state(tx)?;
        let max_locked_until = now_ts.saturating_add(MAX_COOLDOWN_SECS);
        if state.locked_until > max_locked_until {
            state.locked_until = max_locked_until;
            // Kept in memory too: were it only written, a full disk would start the wait anew each time.
            *self.unsaved_gate() = Some(state);
            write_gate(tx, state)?;
        }
        let locked_until = state.locked_until;
        if locked_until > now_ts {
            let retry_after = locked_until - now_ts;
            return Err(ApiError::TooManyRequests {
                detail: format!("Too many failed attempts. Retry in {retry_after} seconds."),
                retry_after_secs: retry_after,
            });
        }
        Ok(())
    }

    /// Counts a wrong proof, commits, and returns how long the next try has to wait.
    fn record_failure(&self, tx: Transaction<'_>) -> Result<i64, ApiError> {
        if !self.rate_limit_enabled {
            return Ok(0);
        }
        let failures = self.gate_state(&tx)?.failures.saturating_add(1);
        let cooldown = cooldown_for_failures(failures);
        let locked_until = if cooldown > 0 {
            Utc::now().timestamp() + cooldown
        } else {
            0
        };
        self.commit_gate(
            tx,
            GateState {
                failures,
                locked_until,
            },
        );
        Ok(cooldown)
    }
}

fn write_gate(tx: &Transaction<'_>, state: GateState) -> rusqlite::Result<()> {
    tx.execute(
        "UPDATE gate_rate_limit SET consecutive_failures = ?1, locked_until = ?2 WHERE id = 1",
        params![state.failures, state.locked_until],
    )?;
    Ok(())
}

/// Leaves the `-wal` and `-shm` files where they are when the database is closed. To make
/// them anew takes room, so on a full disk the next start would fail.
pub(crate) fn keep_wal_files(conn: &Connection) -> rusqlite::Result<()> {
    conn.file_control(Some(MAIN_DB), FileControl::PersistWal(&mut 1))
}

/// An error in words that name a full disk. SQLite calls it an "I/O error" when the
/// room is missing for the `-shm` file.
pub(crate) fn explain(e: &rusqlite::Error) -> String {
    let cure = "free some space on the server, then try again";
    match e.sqlite_error_code() {
        Some(ErrorCode::DiskFull) => format!("the disk is full: {cure}"),
        Some(ErrorCode::SystemIoFailure) => format!("{e}. The disk may be full: {cure}"),
        _ => e.to_string(),
    }
}

fn truncate_wal(conn: &Connection) -> Result<(), String> {
    let busy: i64 = conn
        .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if busy != 0 {
        return Err("the database is in use by another process".to_string());
    }
    Ok(())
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

fn list_revisions(tx: &Transaction<'_>) -> Result<Vec<RevisionSummary>, ApiError> {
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

#[cfg(test)]
pub(crate) mod tests {
    use std::path::PathBuf;

    use base64::Engine as _;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use tempfile::TempDir;

    use super::*;

    pub(crate) fn open(max_revisions: usize) -> (VaultDb, PathBuf, TempDir) {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("vault.db");
        (reopen(&path, max_revisions), path, dir)
    }

    fn reopen(path: &Path, max_revisions: usize) -> VaultDb {
        VaultDb::open(path, 1024 * 1024, max_revisions, 600, true).unwrap()
    }

    pub(crate) fn proof(n: u8) -> String {
        URL_SAFE_NO_PAD.encode([n; 32])
    }

    /// A blob of 9000 bytes that differs from every other one in each of its pieces.
    pub(crate) fn blob(n: u8) -> String {
        let bytes: Vec<u8> = (0..9000u32)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8 ^ n)
            .collect();
        URL_SAFE_NO_PAD.encode(bytes)
    }

    fn kdf() -> KdfParams {
        KdfParams {
            algorithm: "argon2id".to_string(),
            memory_kib: 65536,
            iterations: 3,
            parallelism: 1,
        }
    }

    /// Version 1 holds blob(1) and opens with proof(1).
    pub(crate) fn create_vault(db: &VaultDb) {
        let seed = db.issue_challenge().unwrap().gate_seed;
        db.init_vault(&seed, &proof(1), &proof(9), &kdf(), &blob(1))
            .unwrap();
    }

    fn rekey(db: &VaultDb, old: u8, version: i64, seed: &str) -> Result<RekeyResponse, ApiError> {
        db.rekey_vault(
            &proof(old),
            version,
            seed,
            &proof(3),
            &proof(8),
            &kdf(),
            &blob(30),
        )
    }

    type Request = fn(&VaultDb, u8) -> Result<(), ApiError>;

    /// Every request behind the gate, on a vault at version 2 with one snapshot.
    const GATED: [(&str, Request); 5] = [
        ("unlock", |db, p| db.unlock(&proof(p)).map(drop)),
        ("save", |db, p| {
            db.update_blob(&proof(p), 2, &blob(20)).map(drop)
        }),
        ("rekey", |db, p| {
            let seed = db.issue_challenge()?.gate_seed;
            rekey(db, p, 2, &seed).map(drop)
        }),
        ("snapshot", |db, p| {
            db.fetch_revision(1, &proof(p)).map(drop)
        }),
        ("reset", |db, p| db.reset_vault(&proof(p), "RESET_VAULT")),
    ];

    fn sql(db: &VaultDb, text: &str) {
        db.conn.lock().unwrap().execute_batch(text).unwrap();
    }

    fn end_wait(db: &VaultDb) {
        sql(db, "UPDATE gate_rate_limit SET locked_until = 0");
        if let Some(state) = db.unsaved_gate().as_mut() {
            state.locked_until = 0;
        }
    }

    fn wait_of(result: Result<(), ApiError>) -> i64 {
        match result {
            Err(ApiError::TooManyRequests {
                retry_after_secs, ..
            }) => retry_after_secs,
            other => panic!("expected a wait, got {other:?}"),
        }
    }

    fn versions(db: &VaultDb) -> Vec<i64> {
        let vault = db.unlock(&proof(1)).unwrap();
        vault.revisions.iter().map(|r| r.version).collect()
    }

    #[test]
    fn every_gated_request_needs_the_right_proof_and_waits_after_wrong_ones() {
        for (name, request) in GATED {
            let (db, _path, _dir) = open(3);
            create_vault(&db);
            db.update_blob(&proof(1), 1, &blob(2)).unwrap();

            for _ in 0..3 {
                let refused = request(&db, 7);
                assert!(
                    matches!(refused, Err(ApiError::Unauthorized(_))),
                    "{name}: {refused:?}"
                );
            }
            assert_eq!(wait_of(request(&db, 7)), 5, "{name}");
            // While the wait lasts, the right proof is not told apart from a wrong one.
            assert!(wait_of(request(&db, 1)) <= 5, "{name}");

            end_wait(&db);
            let vault = db.unlock(&proof(1)).unwrap();
            assert_eq!(
                (vault.version, vault.encrypted_blob),
                (2, blob(2)),
                "{name}"
            );
            request(&db, 1).unwrap_or_else(|e| panic!("{name}: {e:?}"));
        }
    }

    #[test]
    fn a_wait_and_the_count_behind_it_outlive_a_restart() {
        let (db, path, _dir) = open(3);
        create_vault(&db);
        for _ in 0..4 {
            db.unlock(&proof(7)).unwrap_err();
        }
        drop(db);
        let db = reopen(&path, 3);
        assert!(wait_of(db.unlock(&proof(1)).map(drop)) <= 5);
        for wait in [15, 30, 60, 300, 300] {
            end_wait(&db);
            assert_eq!(wait_of(db.unlock(&proof(7)).map(drop)), wait);
        }
    }

    #[test]
    fn a_commit_waits_for_the_disk() {
        let (db, _path, _dir) = open(3);
        let conn = db.conn.lock().unwrap();
        let level: i64 = conn
            .query_row("PRAGMA synchronous", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            level, 2,
            "FULL: a save that was confirmed outlives a power cut"
        );
    }

    #[test]
    fn status_tells_what_the_browser_needs_to_make_the_key_again() {
        let (db, _path, _dir) = open(3);
        let seed = db.issue_challenge().unwrap().gate_seed;
        db.init_vault(&seed, &proof(1), &proof(9), &kdf(), &blob(1))
            .unwrap();
        let unlocked = db.unlock(&proof(1)).unwrap();
        let status = db.status().unwrap();
        for (salt, params, gate_seed) in [
            (unlocked.kdf_salt, unlocked.kdf_params, unlocked.gate_seed),
            (
                status.kdf_salt.unwrap(),
                status.kdf_params.unwrap(),
                status.gate_seed.unwrap(),
            ),
        ] {
            assert_eq!((salt, params, gate_seed), (proof(9), kdf(), seed.clone()));
        }
    }

    #[test]
    fn a_reset_needs_the_word_and_a_new_vault_needs_an_empty_place() {
        let (db, _path, _dir) = open(3);
        create_vault(&db);
        for word in ["", "reset_vault", "RESET"] {
            let refused = db.reset_vault(&proof(1), word);
            assert!(matches!(refused, Err(ApiError::BadRequest(_))), "{word}");
        }
        let seed = db.issue_challenge().unwrap().gate_seed;
        let refused = db.init_vault(&seed, &proof(2), &proof(9), &kdf(), &blob(2));
        assert!(matches!(refused, Err(ApiError::Conflict(_))));
        assert_eq!(db.unlock(&proof(1)).unwrap().encrypted_blob, blob(1));
    }

    #[test]
    fn a_snapshot_is_the_one_that_was_asked_for() {
        let (db, _path, _dir) = open(2);
        create_vault(&db);
        for v in 1..=3 {
            db.update_blob(&proof(1), v, &blob(v as u8 + 1)).unwrap();
        }
        for id in [2, 3] {
            let snapshot = db.fetch_revision(id, &proof(1)).unwrap();
            assert_eq!((snapshot.id, snapshot.encrypted_blob), (id, blob(id as u8)));
        }
        // The first one is no longer kept, and no other one stands in for it.
        let gone = db.fetch_revision(1, &proof(1));
        assert!(matches!(gone, Err(ApiError::NotFound(_))));
    }

    #[test]
    fn wrong_proofs_count_even_when_they_cannot_be_written_down() {
        for (name, request) in GATED {
            let (db, _path, _dir) = open(3);
            create_vault(&db);
            db.update_blob(&proof(1), 1, &blob(2)).unwrap();
            db.unlock(&proof(7)).unwrap_err();
            sql(
                &db,
                "CREATE TRIGGER full BEFORE UPDATE ON gate_rate_limit
                 BEGIN SELECT RAISE(ABORT, 'no room'); END",
            );
            for _ in 0..2 {
                request(&db, 7).unwrap_err();
            }
            assert_eq!(wait_of(request(&db, 7)), 5, "{name}");
            assert!(wait_of(request(&db, 1)) <= 5, "{name}");

            // After the wait the owner gets in, though the count cannot be cleared either.
            db.unsaved_gate().as_mut().unwrap().locked_until = 0;
            assert_eq!(db.unlock(&proof(1)).unwrap().version, 2, "{name}");
            assert!(matches!(
                db.unlock(&proof(7)),
                Err(ApiError::Unauthorized(_))
            ));

            // With room again the count is stored again.
            sql(&db, "DROP TRIGGER full");
            db.unlock(&proof(7)).unwrap_err();
            assert!(db.unsaved_gate().is_none(), "{name}");
            db.unlock(&proof(1)).unwrap();
        }
    }

    #[test]
    fn a_save_without_room_names_the_full_disk_and_keeps_the_last_version() {
        let (db, _path, _dir) = open(3);
        create_vault(&db);
        sql(&db, "PRAGMA max_page_count = 1");
        let refused = db.update_blob(&proof(1), 1, &blob(2));
        assert!(matches!(refused, Err(ApiError::DiskFull(_))), "{refused:?}");
        let vault = db.unlock(&proof(1)).unwrap();
        assert_eq!((vault.version, vault.encrypted_blob), (1, blob(1)));
    }

    #[test]
    fn nothing_is_saved_into_a_database_file_that_was_moved_away() {
        let (db, path, dir) = open(3);
        create_vault(&db);
        let seed = db.issue_challenge().unwrap().gate_seed;
        let away = dir.path().join("away.db");
        std::fs::rename(&path, &away).unwrap();
        // Gone, and then another file in its place.
        for _ in 0..2 {
            for refused in [
                db.health_check(),
                db.update_blob(&proof(1), 1, &blob(2)).map(drop),
                rekey(&db, 1, 1, &seed).map(drop),
                db.reset_vault(&proof(1), "RESET_VAULT"),
            ] {
                assert!(
                    matches!(refused, Err(ApiError::DatabaseMoved)),
                    "{refused:?}"
                );
            }
            std::fs::copy(&away, &path).unwrap();
        }
        assert_eq!(db.unlock(&proof(1)).unwrap().encrypted_blob, blob(1));

        std::fs::rename(&away, &path).unwrap();
        db.health_check().unwrap();
        db.update_blob(&proof(1), 1, &blob(2)).unwrap();
        sql(&db, "DROP TABLE vault_state");
        assert!(db.health_check().is_err());
    }

    #[test]
    fn a_new_passphrase_needs_a_live_seed_of_this_server_and_the_current_version() {
        let (db, _path, _dir) = open(3);
        create_vault(&db);
        let refused = rekey(&db, 1, 1, &proof(5));
        assert!(matches!(refused, Err(ApiError::BadRequest(_))));

        let seed = db.issue_challenge().unwrap().gate_seed;
        let refused = rekey(&db, 1, 2, &seed);
        assert!(matches!(refused, Err(ApiError::Conflict(_))));

        sql(&db, "UPDATE pending_challenges SET expires_at = 1");
        let refused = rekey(&db, 1, 1, &seed);
        assert!(matches!(refused, Err(ApiError::BadRequest(_))));
        assert_eq!(db.unlock(&proof(1)).unwrap().version, 1);

        // A seed is good for one passphrase, and so are those handed out before it.
        let seeds = [(); 2].map(|()| db.issue_challenge().unwrap().gate_seed);
        rekey(&db, 1, 1, &seeds[0]).unwrap();
        for seed in &seeds {
            let refused = rekey(&db, 3, 2, seed);
            assert!(matches!(refused, Err(ApiError::BadRequest(_))));
        }
    }

    #[test]
    fn a_new_vault_needs_a_live_seed() {
        let (db, _path, _dir) = open(3);
        let seed = db.issue_challenge().unwrap().gate_seed;
        sql(&db, "UPDATE pending_challenges SET expires_at = 1");
        let refused = db.init_vault(&seed, &proof(1), &proof(9), &kdf(), &blob(1));
        assert!(matches!(refused, Err(ApiError::BadRequest(_))));
    }

    #[test]
    fn only_the_latest_snapshots_are_kept_and_a_lower_limit_counts_from_the_next_save() {
        let (db, path, _dir) = open(3);
        create_vault(&db);
        for v in 1..=5 {
            db.update_blob(&proof(1), v, &blob(2)).unwrap();
        }
        assert_eq!(versions(&db), [5, 4, 3]);
        drop(db);

        // A mistyped limit costs nothing until something is saved.
        let db = reopen(&path, 0);
        assert_eq!(versions(&db), [5, 4, 3]);
        let saved = db.update_blob(&proof(1), 6, &blob(2)).unwrap();
        assert!(saved.revisions.is_empty());
        assert!(versions(&db).is_empty());
    }

    pub(crate) fn wal_len(path: &Path) -> u64 {
        assert!(path.with_extension("db-shm").exists());
        path.with_extension("db-wal").metadata().unwrap().len()
    }

    #[test]
    fn a_stop_leaves_the_wal_files_for_a_start_on_a_full_disk_and_empties_them() {
        let (db, path, _dir) = open(3);
        create_vault(&db);
        assert!(wal_len(&path) > 0);
        db.checkpoint_truncate();
        drop(db);
        assert_eq!(wal_len(&path), 0);
    }

    #[test]
    fn old_ciphertext_that_a_killed_server_left_in_the_wal_file_is_wiped_by_the_next() {
        let (db, path, _dir) = open(0);
        create_vault(&db);
        db.update_blob(&proof(1), 1, &blob(2)).unwrap();
        drop(db);
        assert!(pieces_on_disk(&path, &blob(1)) > 200);
        reopen(&path, 0).health_check().unwrap();
        assert_eq!(pieces_on_disk(&path, &blob(1)), 0);
    }

    /// How many pieces of `text` can be found in the database's files.
    pub(crate) fn pieces_on_disk(path: &Path, text: &str) -> usize {
        let files: Vec<Vec<u8>> = ["", "-wal", "-shm"]
            .iter()
            .filter_map(|suffix| {
                let mut name = path.as_os_str().to_os_string();
                name.push(suffix);
                std::fs::read(name).ok()
            })
            .collect();
        text.as_bytes()
            .chunks(48)
            .filter(|piece| files.iter().any(|f| f.windows(48).any(|w| w == *piece)))
            .count()
    }

    #[test]
    fn replaced_ciphertext_leaves_the_disk_after_a_new_passphrase_and_after_a_reset() {
        let (db, path, _dir) = open(3);
        create_vault(&db);
        db.update_blob(&proof(1), 1, &blob(2)).unwrap();
        assert!(pieces_on_disk(&path, &blob(1)) > 200);

        // Another reader keeps the file from being emptied: the change is done all the same.
        sql(&db, "PRAGMA busy_timeout = 0");
        let reader = Connection::open(&path).unwrap();
        reader
            .execute_batch("BEGIN; SELECT COUNT(*) FROM vault_state")
            .unwrap();
        let seed = db.issue_challenge().unwrap().gate_seed;
        rekey(&db, 1, 2, &seed).unwrap();
        assert!(pieces_on_disk(&path, &blob(2)) > 200);

        // The next request, whichever it is, makes up for it.
        reader.execute_batch("COMMIT").unwrap();
        db.health_check().unwrap();
        for old in [blob(1), blob(2)] {
            assert_eq!(pieces_on_disk(&path, &old), 0);
        }

        db.reset_vault(&proof(3), "RESET_VAULT").unwrap();
        assert_eq!(pieces_on_disk(&path, &blob(30)), 0);
    }
}
