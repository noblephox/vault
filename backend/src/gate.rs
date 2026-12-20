use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::error::ApiError;

pub const MIN_MEMORY_KIB: u32 = 32_768; // 32 MiB floor
pub const MAX_MEMORY_KIB: u32 = 524_288; // 512 MiB cap
pub const MIN_ITERATIONS: u32 = 2;
pub const MAX_ITERATIONS: u32 = 32;
pub const MIN_PARALLELISM: u32 = 1;
pub const MAX_PARALLELISM: u32 = 4;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct KdfParams {
    pub algorithm: String,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

impl KdfParams {
    pub fn validate(&self) -> Result<(), ApiError> {
        if self.algorithm != "argon2id" {
            return Err(ApiError::BadRequest(
                "Only argon2id KDF is supported.".to_string(),
            ));
        }
        if !(MIN_MEMORY_KIB..=MAX_MEMORY_KIB).contains(&self.memory_kib) {
            return Err(ApiError::BadRequest(format!(
                "KDF memory_kib must be between {MIN_MEMORY_KIB} and {MAX_MEMORY_KIB}."
            )));
        }
        if !(MIN_ITERATIONS..=MAX_ITERATIONS).contains(&self.iterations) {
            return Err(ApiError::BadRequest(format!(
                "KDF iterations must be between {MIN_ITERATIONS} and {MAX_ITERATIONS}."
            )));
        }
        if !(MIN_PARALLELISM..=MAX_PARALLELISM).contains(&self.parallelism) {
            return Err(ApiError::BadRequest(format!(
                "KDF parallelism must be between {MIN_PARALLELISM} and {MAX_PARALLELISM}."
            )));
        }
        Ok(())
    }
}

/// Generate a 32-byte cryptographically random server gate seed encoded as base64url (no padding).
pub fn generate_gate_seed() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Validate a base64url-encoded 32-byte gate proof and return its SHA-256 digest.
/// The server only stores SHA-256(gate_proof), never the raw proof itself.
pub fn hash_gate_proof(proof_b64: &str) -> Result<[u8; 32], ApiError> {
    let decoded = URL_SAFE_NO_PAD
        .decode(proof_b64.trim())
        .map_err(|_| ApiError::BadRequest("Invalid gate_proof encoding.".to_string()))?;
    if decoded.len() != 32 {
        return Err(ApiError::BadRequest(
            "gate_proof must decode to 32 bytes.".to_string(),
        ));
    }
    let mut hasher = Sha256::new();
    hasher.update(&decoded);
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    Ok(out)
}

/// Constant-time comparison between a submitted gate proof and the stored SHA-256 digest.
pub fn verify_gate_proof(proof_b64: &str, stored_hash: &[u8]) -> Result<bool, ApiError> {
    if stored_hash.len() != 32 {
        return Err(ApiError::Internal(
            "corrupted stored gate_proof_hash length".to_string(),
        ));
    }
    let candidate = hash_gate_proof(proof_b64)?;
    Ok(bool::from(candidate.ct_eq(stored_hash)))
}

/// Constant-time comparison for optional server API Bearer token.
pub fn verify_bearer_token(header_val: Option<&str>, expected: &str) -> bool {
    let Some(raw) = header_val else {
        return false;
    };
    let Some(token) = raw.strip_prefix("Bearer ") else {
        return false;
    };
    let a = Sha256::digest(token.as_bytes());
    let b = Sha256::digest(expected.as_bytes());
    bool::from(a.ct_eq(&b))
}

/// Validate base64url salt (16..=64 decoded bytes).
pub fn validate_salt(salt_b64: &str) -> Result<(), ApiError> {
    let decoded = URL_SAFE_NO_PAD
        .decode(salt_b64.trim())
        .map_err(|_| ApiError::BadRequest("Invalid kdf_salt encoding.".to_string()))?;
    if !(16..=64).contains(&decoded.len()) {
        return Err(ApiError::BadRequest(
            "kdf_salt must decode to between 16 and 64 bytes.".to_string(),
        ));
    }
    Ok(())
}

/// Validate encrypted blob (non-empty base64url, decoded >= 28 bytes for 12B nonce + 16B GCM tag,
/// and <= max_blob_bytes). Returns decoded byte length.
pub fn validate_encrypted_blob(blob_b64: &str, max_blob_bytes: usize) -> Result<usize, ApiError> {
    let trimmed = blob_b64.trim();
    if trimmed.is_empty() {
        return Err(ApiError::BadRequest(
            "encrypted_blob cannot be empty.".to_string(),
        ));
    }
    let decoded = URL_SAFE_NO_PAD
        .decode(trimmed)
        .map_err(|_| ApiError::BadRequest("Invalid encrypted_blob encoding.".to_string()))?;
    if decoded.len() < 28 {
        return Err(ApiError::BadRequest(
            "encrypted_blob is too short to be valid AEAD ciphertext.".to_string(),
        ));
    }
    if decoded.len() > max_blob_bytes {
        return Err(ApiError::PayloadTooLarge(format!(
            "encrypted_blob exceeds maximum allowed size ({max_blob_bytes} bytes)."
        )));
    }
    Ok(decoded.len())
}

/// Compute progressive cooldown in seconds for consecutive failed gate attempts.
pub fn cooldown_for_failures(consecutive_failures: u32) -> i64 {
    match consecutive_failures {
        0..=3 => 0,
        4 => 5,
        5 => 15,
        6 => 30,
        7 => 60,
        _ => 300,
    }
}
