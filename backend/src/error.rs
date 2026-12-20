use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;

#[derive(Debug)]
pub enum ApiError {
    BadRequest(String),
    Unauthorized(String),
    NotFound(String),
    Conflict(String),
    PayloadTooLarge(String),
    TooManyRequests {
        detail: String,
        retry_after_secs: i64,
    },
    Internal(String),
}

#[derive(Serialize)]
struct ErrorBody {
    detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    retry_after_seconds: Option<i64>,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            Self::BadRequest(detail) => (
                StatusCode::BAD_REQUEST,
                axum::Json(ErrorBody {
                    detail,
                    retry_after_seconds: None,
                }),
            )
                .into_response(),
            Self::Unauthorized(detail) => (
                StatusCode::UNAUTHORIZED,
                axum::Json(ErrorBody {
                    detail,
                    retry_after_seconds: None,
                }),
            )
                .into_response(),
            Self::NotFound(detail) => (
                StatusCode::NOT_FOUND,
                axum::Json(ErrorBody {
                    detail,
                    retry_after_seconds: None,
                }),
            )
                .into_response(),
            Self::Conflict(detail) => (
                StatusCode::CONFLICT,
                axum::Json(ErrorBody {
                    detail,
                    retry_after_seconds: None,
                }),
            )
                .into_response(),
            Self::PayloadTooLarge(detail) => (
                StatusCode::PAYLOAD_TOO_LARGE,
                axum::Json(ErrorBody {
                    detail,
                    retry_after_seconds: None,
                }),
            )
                .into_response(),
            Self::TooManyRequests {
                detail,
                retry_after_secs,
            } => {
                let mut res = (
                    StatusCode::TOO_MANY_REQUESTS,
                    axum::Json(ErrorBody {
                        detail,
                        retry_after_seconds: Some(retry_after_secs),
                    }),
                )
                    .into_response();
                if let Ok(val) = HeaderValue::from_str(&retry_after_secs.max(1).to_string()) {
                    res.headers_mut().insert(header::RETRY_AFTER, val);
                }
                res
            }
            Self::Internal(detail) => {
                tracing::error!(error = %detail, "internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    axum::Json(ErrorBody {
                        detail: "Internal server error.".to_string(),
                        retry_after_seconds: None,
                    }),
                )
                    .into_response()
            }
        }
    }
}

impl From<rusqlite::Error> for ApiError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Internal(format!("sqlite error: {err}"))
    }
}
