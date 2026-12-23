//! Tauri command error payloads understood by `@sabryio/orpc-tauri`.
//!
//! The link's error converter reads `{ defined, code, message, data }` and
//! preserves those fields on the resulting `ORPCError`. The `code` values and
//! `data` shapes mirror the error definitions declared in the frontend
//! contract (`src/rpc/contract.ts`).

use drugeye_api::DrugEyeError;
use serde::Serialize;

/// Serialized error returned by every DrugEye Tauri command.
#[derive(Debug, Serialize)]
pub struct AppError {
    defined: bool,
    code: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<serde_json::Value>,
}

impl AppError {
    fn new(code: &'static str, message: String, data: Option<serde_json::Value>) -> Self {
        Self {
            defined: true,
            code,
            message,
            data,
        }
    }
}

impl From<DrugEyeError> for AppError {
    fn from(error: DrugEyeError) -> Self {
        let message = error.to_string();
        match error {
            DrugEyeError::InvalidInput(_) => Self::new("INVALID_INPUT", message, None),
            DrugEyeError::InvalidUrl { url, .. } => Self::new(
                "INVALID_URL",
                message,
                Some(serde_json::json!({ "url": url })),
            ),
            DrugEyeError::MissingViewState { url } => Self::new(
                "MISSING_VIEWSTATE",
                message,
                Some(serde_json::json!({ "url": url })),
            ),
            DrugEyeError::Upstream {
                url,
                attempts,
                message: _,
            } => Self::new(
                "UPSTREAM",
                message,
                Some(serde_json::json!({ "url": url, "attempts": attempts })),
            ),
        }
    }
}
