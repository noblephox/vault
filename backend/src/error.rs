use axum::extract::rejection::JsonRejection;
use axum::extract::{FromRequest, Request};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;

#[derive(Debug)]
pub enum ApiError {
    BadRequest(String),
    Unauthorized(String),
    UnauthorizedToken(String),
    NotFound(String),
    Conflict(String),
    PayloadTooLarge(String),
    TooManyRequests {
        detail: String,
        retry_after_secs: i64,
    },
    DiskFull(String),
    DatabaseMoved,
    Internal(String),
}

#[derive(Serialize)]
struct ErrorBody {
    detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    retry_after_seconds: Option<i64>,
}

/// JSON extractor that turns all Axum `JsonRejection` errors into structured JSON `ApiError` responses.
pub struct AppJson<T>(pub T);

impl<S, T> FromRequest<S> for AppJson<T>
where
    axum::Json<T>: FromRequest<S, Rejection = JsonRejection>,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        match axum::Json::<T>::from_request(req, state).await {
            Ok(axum::Json(value)) => Ok(Self(value)),
            Err(rejection) => Err(map_json_rejection(rejection)),
        }
    }
}

fn map_json_rejection(rejection: JsonRejection) -> ApiError {
    if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE {
        return ApiError::PayloadTooLarge("Request body exceeds maximum allowed size.".to_string());
    }
    match rejection {
        JsonRejection::JsonDataError(err) => ApiError::BadRequest(err.body_text()),
        JsonRejection::JsonSyntaxError(err) => ApiError::BadRequest(err.body_text()),
        JsonRejection::MissingJsonContentType(err) => ApiError::BadRequest(err.body_text()),
        JsonRejection::BytesRejection(err) => ApiError::BadRequest(err.body_text()),
        other => ApiError::BadRequest(other.body_text()),
    }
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
            Self::UnauthorizedToken(detail) => {
                let mut res = (
                    StatusCode::UNAUTHORIZED,
                    axum::Json(ErrorBody {
                        detail,
                        retry_after_seconds: None,
                    }),
                )
                    .into_response();
                res.headers_mut()
                    .insert(header::WWW_AUTHENTICATE, HeaderValue::from_static("Bearer"));
                res
            }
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
            Self::DiskFull(detail) => {
                tracing::error!(error = %detail, "the server's disk is full; the change was not saved");
                (
                    StatusCode::INSUFFICIENT_STORAGE,
                    axum::Json(ErrorBody {
                        detail: "The server's disk is full. The change was not saved. Free some space on the server, then try again.".to_string(),
                        retry_after_seconds: None,
                    }),
                )
                    .into_response()
            }
            Self::DatabaseMoved => {
                tracing::error!(
                    "the database file was moved, deleted or replaced; nothing is saved until it is back or the server is restarted"
                );
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    axum::Json(ErrorBody {
                        detail: "The database file on the server was moved, deleted or replaced. The change was not saved. Export an encrypted backup in Settings before the server is restarted.".to_string(),
                        retry_after_seconds: None,
                    }),
                )
                    .into_response()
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
        let detail = format!("sqlite error: {err}");
        match err.sqlite_error_code() {
            Some(rusqlite::ErrorCode::DiskFull) => Self::DiskFull(detail),
            _ => Self::Internal(detail),
        }
    }
}

#[cfg(test)]
mod tests {
    use http_body_util::BodyExt;

    use super::*;

    #[tokio::test]
    async fn an_internal_error_keeps_its_cause_out_of_the_answer() {
        let answer = ApiError::Internal("no such table: vault_state".to_string()).into_response();
        assert_eq!(answer.status(), StatusCode::INTERNAL_SERVER_ERROR);
        let body = answer.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], br#"{"detail":"Internal server error."}"#);
    }
}
