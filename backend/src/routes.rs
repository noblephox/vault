use std::sync::Arc;
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, Path, Request, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::TraceLayer;

use crate::db::VaultDb;
use crate::error::{ApiError, AppJson};
use crate::gate::{KdfParams, verify_bearer_token};

const SMALL_BODY_LIMIT: usize = 4 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone)]
pub struct AppState {
    pub db: VaultDb,
    pub api_token: Option<Arc<String>>,
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    db: &'static str,
}

#[derive(Deserialize)]
struct InitRequest {
    gate_seed: String,
    gate_proof: String,
    kdf_salt: String,
    kdf_params: KdfParams,
    encrypted_blob: String,
}

#[derive(Deserialize)]
struct UnlockRequest {
    gate_proof: String,
}

#[derive(Deserialize)]
struct UpdateRequest {
    gate_proof: String,
    expected_version: i64,
    encrypted_blob: String,
}

#[derive(Deserialize)]
struct RekeyRequest {
    current_gate_proof: String,
    expected_version: i64,
    new_gate_seed: String,
    new_gate_proof: String,
    new_kdf_salt: String,
    new_kdf_params: KdfParams,
    new_encrypted_blob: String,
}

#[derive(Deserialize)]
struct ResetRequest {
    gate_proof: String,
    confirm: String,
}

#[derive(Serialize)]
struct ResetResponse {
    reset: bool,
}

#[derive(Deserialize)]
struct RevisionFetchRequest {
    gate_proof: String,
}

pub fn build_router(state: AppState, max_blob_bytes: usize) -> Router {
    // Allow headroom for base64 encoding (~1.34x) + JSON wrapper.
    let blob_body_limit = max_blob_bytes
        .saturating_mul(3)
        .saturating_div(2)
        .saturating_add(64 * 1024);

    let vault_put = put(vault_update).layer(DefaultBodyLimit::max(blob_body_limit));
    let vault_delete = delete(vault_reset).layer(DefaultBodyLimit::max(SMALL_BODY_LIMIT));

    let v1 = Router::new()
        .route("/vault/status", get(vault_status))
        .route(
            "/vault/challenge",
            post(vault_challenge).layer(DefaultBodyLimit::max(SMALL_BODY_LIMIT)),
        )
        .route(
            "/vault/init",
            post(vault_init).layer(DefaultBodyLimit::max(blob_body_limit)),
        )
        .route(
            "/vault/unlock",
            post(vault_unlock).layer(DefaultBodyLimit::max(SMALL_BODY_LIMIT)),
        )
        .route("/vault", vault_put.merge(vault_delete))
        .route(
            "/vault/rekey",
            post(vault_rekey).layer(DefaultBodyLimit::max(blob_body_limit)),
        )
        .route(
            "/vault/revisions/{id}",
            post(vault_revision_fetch).layer(DefaultBodyLimit::max(SMALL_BODY_LIMIT)),
        )
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            require_api_token,
        ));

    Router::new()
        .route("/healthz", get(healthz))
        .nest("/v1", v1)
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            REQUEST_TIMEOUT,
        ))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn run_db<F, T>(db: VaultDb, f: F) -> Result<T, ApiError>
where
    F: FnOnce(&VaultDb) -> Result<T, ApiError> + Send + 'static,
    T: Send + 'static,
{
    tokio::task::spawn_blocking(move || f(&db))
        .await
        .map_err(|e| ApiError::Internal(format!("blocking db task failed: {e}")))?
}

async fn require_api_token(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    if let Some(expected) = state.api_token.as_deref() {
        let mut auth_headers = req.headers().get_all(header::AUTHORIZATION).iter();
        let first = auth_headers.next();
        if auth_headers.next().is_some() {
            return Err(ApiError::UnauthorizedToken(
                "Multiple Authorization headers are not allowed.".to_string(),
            ));
        }
        let auth = first.and_then(|v| v.to_str().ok());
        if !verify_bearer_token(auth, expected) {
            return Err(ApiError::UnauthorizedToken(
                "Missing or invalid backend API token.".to_string(),
            ));
        }
    }
    Ok(next.run(req).await)
}

async fn healthz(State(state): State<AppState>) -> Result<Json<HealthResponse>, ApiError> {
    run_db(state.db, |db| db.health_check()).await?;
    Ok(Json(HealthResponse {
        status: "ok",
        db: "ok",
    }))
}

async fn vault_status(
    State(state): State<AppState>,
) -> Result<Json<crate::db::VaultStatus>, ApiError> {
    let status = run_db(state.db, |db| db.status()).await?;
    Ok(Json(status))
}

async fn vault_challenge(
    State(state): State<AppState>,
    AppJson(_body): AppJson<Value>,
) -> Result<Json<crate::db::ChallengeResponse>, ApiError> {
    let challenge = run_db(state.db, |db| db.issue_challenge()).await?;
    Ok(Json(challenge))
}

async fn vault_init(
    State(state): State<AppState>,
    AppJson(req): AppJson<InitRequest>,
) -> Result<(StatusCode, Json<crate::db::InitResponse>), ApiError> {
    let res = run_db(state.db, move |db| {
        db.init_vault(
            &req.gate_seed,
            &req.gate_proof,
            &req.kdf_salt,
            &req.kdf_params,
            &req.encrypted_blob,
        )
    })
    .await?;
    Ok((StatusCode::CREATED, Json(res)))
}

async fn vault_unlock(
    State(state): State<AppState>,
    AppJson(req): AppJson<UnlockRequest>,
) -> Result<Json<crate::db::UnlockResponse>, ApiError> {
    let res = run_db(state.db, move |db| db.unlock(&req.gate_proof)).await?;
    Ok(Json(res))
}

async fn vault_update(
    State(state): State<AppState>,
    AppJson(req): AppJson<UpdateRequest>,
) -> Result<Json<crate::db::UpdateResponse>, ApiError> {
    let res = run_db(state.db, move |db| {
        db.update_blob(&req.gate_proof, req.expected_version, &req.encrypted_blob)
    })
    .await?;
    Ok(Json(res))
}

async fn vault_rekey(
    State(state): State<AppState>,
    AppJson(req): AppJson<RekeyRequest>,
) -> Result<Json<crate::db::RekeyResponse>, ApiError> {
    let res = run_db(state.db, move |db| {
        db.rekey_vault(
            &req.current_gate_proof,
            req.expected_version,
            &req.new_gate_seed,
            &req.new_gate_proof,
            &req.new_kdf_salt,
            &req.new_kdf_params,
            &req.new_encrypted_blob,
        )
    })
    .await?;
    Ok(Json(res))
}

async fn vault_reset(
    State(state): State<AppState>,
    AppJson(req): AppJson<ResetRequest>,
) -> Result<Json<ResetResponse>, ApiError> {
    run_db(state.db, move |db| {
        db.reset_vault(&req.gate_proof, &req.confirm)
    })
    .await?;
    Ok(Json(ResetResponse { reset: true }))
}

async fn vault_revision_fetch(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    AppJson(req): AppJson<RevisionFetchRequest>,
) -> Result<Json<crate::db::RevisionDetail>, ApiError> {
    let res = run_db(state.db, move |db| db.fetch_revision(id, &req.gate_proof)).await?;
    Ok(Json(res))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use base64::Engine as _;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use http_body_util::BodyExt;
    use serde_json::{Value, json};
    use tempfile::TempDir;
    use tower::ServiceExt;

    /// A body of which nothing ever arrives.
    struct Never;

    impl axum::body::HttpBody for Never {
        type Data = axum::body::Bytes;
        type Error = std::convert::Infallible;

        fn poll_frame(
            self: std::pin::Pin<&mut Self>,
            _cx: &mut std::task::Context<'_>,
        ) -> std::task::Poll<Option<Result<hyper::body::Frame<Self::Data>, Self::Error>>> {
            std::task::Poll::Pending
        }
    }

    fn test_app(rate_limit: bool, api_token: Option<&str>) -> (Router, TempDir) {
        let dir = TempDir::new().expect("tempdir");
        let db_path = dir.path().join("vault.db");
        let db = VaultDb::open(&db_path, 1024 * 1024, 3, 600, rate_limit).expect("open db");
        let state = AppState {
            db,
            api_token: api_token.map(|t| Arc::new(t.to_string())),
        };
        (build_router(state, 1024 * 1024), dir)
    }

    async fn send_json(
        app: &Router,
        method: &str,
        uri: &str,
        body: Option<Value>,
        token: Option<&str>,
    ) -> (StatusCode, Value) {
        let mut builder = Request::builder().method(method).uri(uri);
        if let Some(t) = token {
            builder = builder.header(header::AUTHORIZATION, format!("Bearer {t}"));
        }
        let req = match body {
            Some(v) => builder
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(v.to_string()))
                .unwrap(),
            None => builder.body(Body::empty()).unwrap(),
        };
        let res = app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, json)
    }

    fn b64_bytes(byte: u8, len: usize) -> String {
        URL_SAFE_NO_PAD.encode(vec![byte; len])
    }

    fn valid_kdf() -> Value {
        json!({
            "algorithm": "argon2id",
            "memory_kib": 131072,
            "iterations": 6,
            "parallelism": 1
        })
    }

    #[tokio::test]
    async fn full_lifecycle_gate_revisions_rekey_and_reset() {
        let (app, _dir) = test_app(false, None);

        // 1. Health & uninitialized status
        let (st, body) = send_json(&app, "GET", "/healthz", None, None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["status"], "ok");

        let (st, body) = send_json(&app, "GET", "/v1/vault/status", None, None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["initialized"], false);

        // 2. Request server challenge seed
        let (st, chal) =
            send_json(&app, "POST", "/v1/vault/challenge", Some(json!({})), None).await;
        assert_eq!(st, StatusCode::OK);
        let seed = chal["gate_seed"].as_str().unwrap().to_string();
        assert!(!seed.is_empty());

        let proof_v1 = b64_bytes(0xAA, 32);
        let wrong_proof = b64_bytes(0xBB, 32);
        let salt_v1 = b64_bytes(0x11, 32);
        let blob_v1 = b64_bytes(0x22, 64);

        // 3. Init fails with unknown seed
        let (st, _) = send_json(
            &app,
            "POST",
            "/v1/vault/init",
            Some(json!({
                "gate_seed": b64_bytes(0x99, 32),
                "gate_proof": proof_v1,
                "kdf_salt": salt_v1,
                "kdf_params": valid_kdf(),
                "encrypted_blob": blob_v1
            })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);

        // 4. Init succeeds with valid server-issued seed
        let (st, init_res) = send_json(
            &app,
            "POST",
            "/v1/vault/init",
            Some(json!({
                "gate_seed": seed,
                "gate_proof": proof_v1,
                "kdf_salt": salt_v1,
                "kdf_params": valid_kdf(),
                "encrypted_blob": blob_v1
            })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(init_res["version"], 1);

        // 5. Status returns metadata + gate_seed, NEVER encrypted_blob
        let (st, status_body) = send_json(&app, "GET", "/v1/vault/status", None, None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(status_body["initialized"], true);
        assert_eq!(status_body["gate_seed"], seed);
        assert!(status_body.get("encrypted_blob").is_none());

        // 6. Unlock with wrong proof fails 401
        let (st, _) = send_json(
            &app,
            "POST",
            "/v1/vault/unlock",
            Some(json!({ "gate_proof": wrong_proof })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // 7. Reset with wrong proof MUST fail 401 (gate protection!)
        let (st, _) = send_json(
            &app,
            "DELETE",
            "/v1/vault",
            Some(json!({ "gate_proof": wrong_proof, "confirm": "RESET_VAULT" })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // 8. Unlock with valid proof returns encrypted blob
        let (st, unlock_res) = send_json(
            &app,
            "POST",
            "/v1/vault/unlock",
            Some(json!({ "gate_proof": proof_v1 })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(unlock_res["encrypted_blob"], blob_v1);
        assert_eq!(unlock_res["version"], 1);

        // 9. Update blob archives previous revision & bumps version
        let blob_v2 = b64_bytes(0x33, 96);
        let (st, upd) = send_json(
            &app,
            "PUT",
            "/v1/vault",
            Some(json!({
                "gate_proof": proof_v1,
                "expected_version": 1,
                "encrypted_blob": blob_v2
            })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(upd["version"], 2);
        let rev_id = upd["revisions"][0]["id"].as_i64().unwrap();

        // Optimistic concurrency conflict check
        let (st, _) = send_json(
            &app,
            "PUT",
            "/v1/vault",
            Some(json!({
                "gate_proof": proof_v1,
                "expected_version": 1,
                "encrypted_blob": blob_v2
            })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::CONFLICT);

        // Fetch archived revision with valid proof
        let (st, rev) = send_json(
            &app,
            "POST",
            &format!("/v1/vault/revisions/{rev_id}"),
            Some(json!({ "gate_proof": proof_v1 })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(rev["encrypted_blob"], blob_v1);

        // 10. Rekey with fresh challenge
        let (_, chal2) =
            send_json(&app, "POST", "/v1/vault/challenge", Some(json!({})), None).await;
        let seed2 = chal2["gate_seed"].as_str().unwrap().to_string();
        let proof_v2 = b64_bytes(0xCC, 32);
        let salt_v2 = b64_bytes(0x44, 32);
        let blob_v3 = b64_bytes(0x55, 112);

        let (st, rekey) = send_json(
            &app,
            "POST",
            "/v1/vault/rekey",
            Some(json!({
                "current_gate_proof": proof_v1,
                "expected_version": 2,
                "new_gate_seed": seed2,
                "new_gate_proof": proof_v2,
                "new_kdf_salt": salt_v2,
                "new_kdf_params": valid_kdf(),
                "new_encrypted_blob": blob_v3
            })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(rekey["version"], 3);

        // Old proof no longer works!
        let (st, _) = send_json(
            &app,
            "POST",
            "/v1/vault/unlock",
            Some(json!({ "gate_proof": proof_v1 })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // New proof unlocks & resets vault cleanly
        let (st, _) = send_json(
            &app,
            "DELETE",
            "/v1/vault",
            Some(json!({ "gate_proof": proof_v2, "confirm": "RESET_VAULT" })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);

        let (st, after) = send_json(&app, "GET", "/v1/vault/status", None, None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(after["initialized"], false);
    }

    // The clock is paused: it jumps ahead when everything waits.
    #[tokio::test(start_paused = true)]
    async fn a_body_that_never_comes_ends_in_a_timeout() {
        let (app, _dir) = test_app(true, None);
        let req = Request::builder()
            .method("POST")
            .uri("/v1/vault/unlock")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::new(Never))
            .unwrap();
        let begin = tokio::time::Instant::now();
        let res = app.oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::REQUEST_TIMEOUT);
        assert!(begin.elapsed() < Duration::from_secs(60));
    }

    #[tokio::test]
    async fn rate_limiting_blocks_repeated_bad_attempts() {
        let (app, _dir) = test_app(true, None);
        let (_, chal) = send_json(&app, "POST", "/v1/vault/challenge", Some(json!({})), None).await;
        let seed = chal["gate_seed"].as_str().unwrap().to_string();
        let proof = b64_bytes(0x10, 32);
        let wrong = b64_bytes(0x20, 32);

        let (st, _) = send_json(
            &app,
            "POST",
            "/v1/vault/init",
            Some(json!({
                "gate_seed": seed,
                "gate_proof": proof,
                "kdf_salt": b64_bytes(0x30, 32),
                "kdf_params": valid_kdf(),
                "encrypted_blob": b64_bytes(0x40, 48)
            })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);

        // Attempts 1..=3 return 401
        for _ in 0..3 {
            let (st, _) = send_json(
                &app,
                "POST",
                "/v1/vault/unlock",
                Some(json!({ "gate_proof": wrong })),
                None,
            )
            .await;
            assert_eq!(st, StatusCode::UNAUTHORIZED);
        }

        // Attempt 4 triggers cooldown 429
        let (st, body) = send_json(
            &app,
            "POST",
            "/v1/vault/unlock",
            Some(json!({ "gate_proof": wrong })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(body["retry_after_seconds"], 5);

        // Even valid proof is blocked during active lockout
        let (st, _) = send_json(
            &app,
            "POST",
            "/v1/vault/unlock",
            Some(json!({ "gate_proof": proof })),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::TOO_MANY_REQUESTS);
    }

    #[tokio::test]
    async fn rejects_weak_kdf_and_enforces_optional_api_token() {
        let (app, _dir) = test_app(false, Some("secret-backend-token"));

        // Missing token -> 401
        let (st, _) = send_json(&app, "GET", "/v1/vault/status", None, None).await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);

        // Healthz remains reachable without token for container probes
        let (st, _) = send_json(&app, "GET", "/healthz", None, None).await;
        assert_eq!(st, StatusCode::OK);

        // Valid token works
        let (st, chal) = send_json(
            &app,
            "POST",
            "/v1/vault/challenge",
            Some(json!({})),
            Some("secret-backend-token"),
        )
        .await;
        assert_eq!(st, StatusCode::OK);

        // Weak KDF (< 32 MiB) refused
        let (st, _) = send_json(
            &app,
            "POST",
            "/v1/vault/init",
            Some(json!({
                "gate_seed": chal["gate_seed"],
                "gate_proof": b64_bytes(0x01, 32),
                "kdf_salt": b64_bytes(0x02, 32),
                "kdf_params": {
                    "algorithm": "argon2id",
                    "memory_kib": 1024,
                    "iterations": 2,
                    "parallelism": 1
                },
                "encrypted_blob": b64_bytes(0x03, 64)
            })),
            Some("secret-backend-token"),
        )
        .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
    }
}
