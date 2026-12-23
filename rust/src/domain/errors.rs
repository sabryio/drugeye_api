//! Domain error hierarchy for the DrugEye client.
//!
//! The domain layer knows nothing about HTTP libraries; infrastructure
//! failures are translated into [`DrugEyeError::Upstream`] at the adapter
//! boundary.

use thiserror::Error;

/// Errors returned by the DrugEye client.
#[derive(Debug, Error)]
pub enum DrugEyeError {
    /// Caller-supplied input failed domain validation.
    #[error("invalid input: {0}")]
    InvalidInput(String),
    /// A URL could not be built or parsed.
    #[error("invalid URL {url}: {message}")]
    InvalidUrl {
        /// The URL that was rejected.
        url: String,
        /// Underlying parse error.
        message: String,
    },
    /// The ASP.NET search page did not contain a `__VIEWSTATE` hidden field.
    #[error("missing ASP.NET __VIEWSTATE on {url}")]
    MissingViewState {
        /// Page that was fetched.
        url: String,
    },
    /// The remote site could not be reached or kept returning HTTP errors.
    #[error("upstream request failed after {attempts} attempt(s) for {url}: {message}")]
    Upstream {
        /// Request URL.
        url: String,
        /// Number of attempts made before giving up.
        attempts: u32,
        /// Last transport or HTTP error description.
        message: String,
    },
}

/// Convenience result alias used by the whole crate.
pub type Result<T> = std::result::Result<T, DrugEyeError>;

impl DrugEyeError {
    /// Build an [`DrugEyeError::InvalidInput`].
    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::InvalidInput(message.into())
    }

    /// Build a [`DrugEyeError::InvalidUrl`].
    pub fn invalid_url(url: impl Into<String>, message: impl Into<String>) -> Self {
        Self::InvalidUrl {
            url: url.into(),
            message: message.into(),
        }
    }

    /// Build a [`DrugEyeError::MissingViewState`].
    pub fn missing_view_state(url: impl Into<String>) -> Self {
        Self::MissingViewState { url: url.into() }
    }

    /// Build a [`DrugEyeError::Upstream`].
    pub fn upstream(url: impl Into<String>, attempts: u32, message: impl Into<String>) -> Self {
        Self::Upstream {
            url: url.into(),
            attempts,
            message: message.into(),
        }
    }

    /// Whether this error was caused by invalid caller input.
    #[must_use]
    pub fn is_invalid_input(&self) -> bool {
        matches!(self, Self::InvalidInput(_))
    }
}
