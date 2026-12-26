pub mod backup;
pub mod config;
pub mod db;
pub mod error;
pub mod gate;
pub mod routes;
pub mod serve;

#[cfg(test)]
mod security_tests {
    use std::sync::Arc;

    use axum::Router;
    use axum::body::Body;
    use axum::http::{Request, StatusCode, header};
    use base64::Engine as _;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use chrono::Utc;
    use http_body_util::BodyExt;
    use rusqlite::Connection;
    use serde_json::{Value, json};
    use tempfile::TempDir;
    use tower::ServiceExt;

    use crate::db::VaultDb;
    use crate::gate::MAX_COOLDOWN_SECS;
    use crate::routes::{AppState, build_router};

    fn make_app(
        rate_limit: bool,
        api_token: Option<&str>,
        max_blob_bytes: usize,
    ) -> (Router, VaultDb, std::path::PathBuf, TempDir) {
        let dir = TempDir::new().expect("tempdir");
        let db_path = dir.path().join("nested").join("vault.db");
        let db = VaultDb::open(&db_path, max_blob_bytes, 3, 600, rate_limit).expect("open db");
        let state = AppState {
            db: db.clone(),
            api_token: api_token.map(|t| Arc::new(t.to_string())),
        };
        (build_router(state, max_blob_bytes), db, db_path, dir)
    }

    fn b64_bytes(byte: u8, len: usize) -> String {
        URL_SAFE_NO_PAD.encode(vec![byte; len])
    }

    fn valid_kdf() -> Value {
        json!({
            "algorithm": "argon2id",
            "memory_kib": 65536,
            "iterations": 3,
            "parallelism": 1
        })
    }

    async fn send_raw(
        app: &Router,
        req: Request<Body>,
    ) -> (StatusCode, axum::http::HeaderMap, Value) {
        let res = app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let headers = res.headers().clone();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, headers, json)
    }

    async fn init_vault_helper(app: &Router, proof: &str, blob: &str) {
        let chal_req = Request::builder()
            .method("POST")
            .uri("/v1/vault/challenge")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{}"))
            .unwrap();
        let (st, _, chal) = send_raw(app, chal_req).await;
        assert_eq!(st, StatusCode::OK);
        let seed = chal["gate_seed"].as_str().unwrap();

        let init_req = Request::builder()
            .method("POST")
            .uri("/v1/vault/init")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                json!({
                    "gate_seed": seed,
                    "gate_proof": proof,
                    "kdf_salt": b64_bytes(0x11, 32),
                    "kdf_params": valid_kdf(),
                    "encrypted_blob": blob,
                })
                .to_string(),
            ))
            .unwrap();
        let (st, _, _) = send_raw(app, init_req).await;
        assert_eq!(st, StatusCode::CREATED);
    }

    #[tokio::test]
    async fn security_headers_present_on_success_and_error_responses() {
        let (app, _db, _path, _dir) = make_app(false, Some("0123456789abcdef"), 1024 * 1024);

        // Unauthenticated 401 still includes security headers + WWW-Authenticate: Bearer
        let req = Request::builder()
            .method("GET")
            .uri("/v1/vault/status")
            .body(Body::empty())
            .unwrap();
        let (st, headers, body) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);
        assert_eq!(headers.get(header::WWW_AUTHENTICATE).unwrap(), "Bearer");
        assert_eq!(headers.get(header::CACHE_CONTROL).unwrap(), "no-store");
        assert_eq!(
            headers.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
            "nosniff"
        );
        assert_eq!(headers.get(header::X_FRAME_OPTIONS).unwrap(), "DENY");
        assert_eq!(headers.get(header::REFERRER_POLICY).unwrap(), "no-referrer");
        assert!(body["detail"].is_string());

        // Authenticated 200 OK includes all security headers
        let req = Request::builder()
            .method("GET")
            .uri("/v1/vault/status")
            .header(header::AUTHORIZATION, "bearer 0123456789abcdef")
            .body(Body::empty())
            .unwrap();
        let (st, headers, _) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(headers.get(header::CACHE_CONTROL).unwrap(), "no-store");
        assert_eq!(
            headers.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
            "nosniff"
        );
        assert_eq!(headers.get(header::X_FRAME_OPTIONS).unwrap(), "DENY");
        assert_eq!(headers.get(header::REFERRER_POLICY).unwrap(), "no-referrer");
    }

    #[tokio::test]
    async fn case_insensitive_bearer_and_duplicate_authorization_rejected() {
        let token = "super-secret-token-1234";
        let (app, _db, _path, _dir) = make_app(false, Some(token), 1024 * 1024);

        for scheme in ["Bearer", "bearer", "BEARER", "BeArEr"] {
            let req = Request::builder()
                .method("GET")
                .uri("/v1/vault/status")
                .header(header::AUTHORIZATION, format!("{scheme} {token}"))
                .body(Body::empty())
                .unwrap();
            let (st, _, _) = send_raw(&app, req).await;
            assert_eq!(st, StatusCode::OK, "scheme {scheme} should succeed");
        }

        // Duplicate Authorization headers must be rejected with 401 + WWW-Authenticate: Bearer
        let req = Request::builder()
            .method("GET")
            .uri("/v1/vault/status")
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let (st, headers, body) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);
        assert_eq!(headers.get(header::WWW_AUTHENTICATE).unwrap(), "Bearer");
        assert!(body["detail"].as_str().unwrap().contains("Multiple"));
    }

    #[tokio::test]
    async fn app_json_returns_json_errors_and_blocks_simple_csrf_on_challenge() {
        let (app, _db, _path, _dir) = make_app(false, None, 1024 * 1024);

        // Missing Content-Type on POST /v1/vault/challenge (simple CSRF request) -> 400 JSON
        let req = Request::builder()
            .method("POST")
            .uri("/v1/vault/challenge")
            .body(Body::empty())
            .unwrap();
        let (st, headers, body) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
        assert!(
            headers
                .get(header::CONTENT_TYPE)
                .unwrap()
                .to_str()
                .unwrap()
                .contains("application/json")
        );
        assert!(body["detail"].is_string());

        // Malformed JSON syntax -> 400 JSON
        let req = Request::builder()
            .method("POST")
            .uri("/v1/vault/unlock")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{not-valid-json"))
            .unwrap();
        let (st, _, body) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
        assert!(body["detail"].is_string());
    }

    #[tokio::test]
    async fn small_endpoints_enforce_4kib_body_limit_with_json_413() {
        let (app, _db, _path, _dir) = make_app(false, None, 1024 * 1024);
        let big_payload = json!({ "gate_proof": "A".repeat(5 * 1024) }).to_string();

        for (method, uri) in [
            ("POST", "/v1/vault/unlock"),
            ("POST", "/v1/vault/challenge"),
            ("DELETE", "/v1/vault"),
            ("POST", "/v1/vault/revisions/1"),
        ] {
            let req = Request::builder()
                .method(method)
                .uri(uri)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(big_payload.clone()))
                .unwrap();
            let (st, _, body) = send_raw(&app, req).await;
            assert_eq!(
                st,
                StatusCode::PAYLOAD_TOO_LARGE,
                "{method} {uri} should enforce 4 KiB limit"
            );
            assert!(
                body["detail"].is_string(),
                "{method} {uri} 413 should return JSON detail"
            );
        }

        // Large blob endpoints accept payloads > 4 KiB
        let proof = b64_bytes(0x55, 32);
        let blob_8k = b64_bytes(0x77, 8 * 1024);
        init_vault_helper(&app, &proof, &blob_8k).await;

        let upd_req = Request::builder()
            .method("PUT")
            .uri("/v1/vault")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                json!({
                    "gate_proof": proof,
                    "expected_version": 1,
                    "encrypted_blob": b64_bytes(0x88, 12 * 1024),
                })
                .to_string(),
            ))
            .unwrap();
        let (st, _, body) = send_raw(&app, upd_req).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["version"], 2);
    }

    #[tokio::test]
    async fn pre_auth_malformed_gate_proof_rejected_without_touching_rate_limit() {
        let (app, _db, db_path, _dir) = make_app(true, None, 1024 * 1024);
        let proof = b64_bytes(0xAA, 32);
        init_vault_helper(&app, &proof, &b64_bytes(0x22, 64)).await;

        // Send 10 malformed proofs (wrong length); must return 400 before acquiring DB / counting failures
        for bad in ["short", &"A".repeat(100), ""] {
            let req = Request::builder()
                .method("POST")
                .uri("/v1/vault/unlock")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "gate_proof": bad }).to_string()))
                .unwrap();
            let (st, _, _) = send_raw(&app, req).await;
            assert_eq!(st, StatusCode::BAD_REQUEST);
        }

        // Verify consecutive_failures stayed 0
        let conn = Connection::open(&db_path).unwrap();
        let failures: u32 = conn
            .query_row(
                "SELECT consecutive_failures FROM gate_rate_limit WHERE id = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(failures, 0);
    }

    #[tokio::test]
    async fn challenge_cap_64_returns_429_without_evicting_active_challenges() {
        let (app, _db, _path, _dir) = make_app(false, None, 1024 * 1024);

        let mut seeds = Vec::new();
        for _ in 0..64 {
            let req = Request::builder()
                .method("POST")
                .uri("/v1/vault/challenge")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from("{}"))
                .unwrap();
            let (st, _, body) = send_raw(&app, req).await;
            assert_eq!(st, StatusCode::OK);
            seeds.push(body["gate_seed"].as_str().unwrap().to_string());
        }

        // 65th challenge must fail with 429 + Retry-After: 5
        let req = Request::builder()
            .method("POST")
            .uri("/v1/vault/challenge")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{}"))
            .unwrap();
        let (st, headers, body) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(headers.get(header::RETRY_AFTER).unwrap(), "5");
        assert_eq!(body["retry_after_seconds"], 5);

        // First issued active challenge must STILL be valid (not evicted!)
        let init_req = Request::builder()
            .method("POST")
            .uri("/v1/vault/init")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                json!({
                    "gate_seed": seeds[0],
                    "gate_proof": b64_bytes(0xAA, 32),
                    "kdf_salt": b64_bytes(0x11, 32),
                    "kdf_params": valid_kdf(),
                    "encrypted_blob": b64_bytes(0x22, 64),
                })
                .to_string(),
            ))
            .unwrap();
        let (st, _, _) = send_raw(&app, init_req).await;
        assert_eq!(st, StatusCode::CREATED);
    }

    #[tokio::test]
    async fn clock_skew_lockout_clamped_to_max_cooldown_and_persisted() {
        let (app, _db, db_path, _dir) = make_app(true, None, 1024 * 1024);
        let proof = b64_bytes(0xAA, 32);
        init_vault_helper(&app, &proof, &b64_bytes(0x22, 64)).await;

        // Simulate backward wall-clock jump leaving locked_until 24h in the future
        let now_ts = Utc::now().timestamp();
        let far_future = now_ts + 86_400;
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute(
                "UPDATE gate_rate_limit SET consecutive_failures = 8, locked_until = ?1 WHERE id = 1",
                rusqlite::params![far_future],
            )
            .unwrap();
        }

        let req = Request::builder()
            .method("POST")
            .uri("/v1/vault/unlock")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({ "gate_proof": proof }).to_string()))
            .unwrap();
        let (st, _, body) = send_raw(&app, req).await;
        assert_eq!(st, StatusCode::TOO_MANY_REQUESTS);
        let retry_after = body["retry_after_seconds"].as_i64().unwrap();
        assert!(
            retry_after <= MAX_COOLDOWN_SECS,
            "retry_after should be clamped to <= {MAX_COOLDOWN_SECS}, got {retry_after}"
        );

        // Verify the clamped locked_until was persisted to SQLite
        let conn = Connection::open(&db_path).unwrap();
        let persisted: i64 = conn
            .query_row(
                "SELECT locked_until FROM gate_rate_limit WHERE id = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            persisted <= Utc::now().timestamp() + MAX_COOLDOWN_SECS,
            "persisted locked_until {persisted} should be clamped"
        );
    }

    #[cfg(unix)]
    #[test]
    fn sqlite_files_and_newly_created_dir_have_restricted_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let (app, db, db_path, _dir) = make_app(false, None, 1024 * 1024);
        let parent_mode = std::fs::metadata(db_path.parent().unwrap())
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(parent_mode, 0o700);

        let db_mode = std::fs::metadata(&db_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(db_mode, 0o600);

        // The files beside it hold the same data. Those that are there already are put right.
        drop((app, db));
        let wal = db_path.with_extension("db-wal");
        std::fs::set_permissions(&wal, std::fs::Permissions::from_mode(0o644)).unwrap();
        let _db = VaultDb::open(&db_path, 1024 * 1024, 3, 600, false).unwrap();
        for file in [wal, db_path.with_extension("db-shm")] {
            let mode = file.metadata().unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "{}", file.display());
        }
    }
}
