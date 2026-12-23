//! Runtime configuration for the DrugEye infrastructure adapters.

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use crate::domain::urls::DEFAULT_BASE_URL;

/// Default browser User-Agent used for requests.
pub const DEFAULT_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) \
AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/// Client configuration (environment and `.env` aware).
#[derive(Debug, Clone)]
pub struct DrugEyeConfig {
    /// Base URL of the Android search application.
    pub base_url: String,
    /// Per-request read timeout.
    pub timeout: Duration,
    /// TCP/TLS connect timeout.
    pub connect_timeout: Duration,
    /// Attempts per HTTP request before raising an upstream error.
    pub max_attempts: u32,
    /// Base delay for linear retry backoff.
    pub retry_backoff: Duration,
    /// Whether TLS certificates are verified (only relevant for `https://`).
    pub verify_tls: bool,
    /// Browser User-Agent sent with requests.
    pub user_agent: String,
}

impl Default for DrugEyeConfig {
    fn default() -> Self {
        Self::from_env()
    }
}

impl DrugEyeConfig {
    /// Read `DRUGEYE_*` variables from the process environment, falling back
    /// to `./.env` or `../.env` (when present), then to the defaults.
    #[must_use]
    pub fn from_env() -> Self {
        let dotenv = read_dotenv();
        let get = |key: &str| -> Option<String> {
            std::env::var(key)
                .ok()
                .filter(|value| !value.trim().is_empty())
                .or_else(|| dotenv.get(key).cloned())
                .filter(|value| !value.trim().is_empty())
        };
        let positive_float = |key: &str, default: f64| -> f64 {
            get(key)
                .and_then(|value| value.trim().parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value > 0.0)
                .unwrap_or(default)
        };
        let non_negative_float = |key: &str, default: f64| -> f64 {
            get(key)
                .and_then(|value| value.trim().parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value >= 0.0)
                .unwrap_or(default)
        };

        let timeout_secs = positive_float("DRUGEYE_TIMEOUT", 20.0);
        let connect_secs = positive_float("DRUGEYE_CONNECT_TIMEOUT", 8.0_f64.min(timeout_secs));
        let retry_backoff_secs = non_negative_float("DRUGEYE_RETRY_BACKOFF", 0.8);
        let max_attempts = get("DRUGEYE_MAX_ATTEMPTS")
            .and_then(|value| value.trim().parse::<u32>().ok())
            .filter(|value| *value >= 1)
            .unwrap_or(6);
        let verify_tls = !matches!(
            get("DRUGEYE_VERIFY_TLS")
                .unwrap_or_else(|| "1".to_string())
                .trim()
                .to_ascii_lowercase()
                .as_str(),
            "0" | "false" | "no" | "off"
        );

        Self {
            base_url: get("DRUGEYE_BASE_URL")
                .unwrap_or_else(|| DEFAULT_BASE_URL.to_string())
                .trim()
                .trim_end_matches('/')
                .to_string(),
            timeout: Duration::from_secs_f64(timeout_secs),
            connect_timeout: Duration::from_secs_f64(connect_secs),
            max_attempts,
            retry_backoff: Duration::from_secs_f64(retry_backoff_secs),
            verify_tls,
            user_agent: get("DRUGEYE_USER_AGENT").unwrap_or_else(|| DEFAULT_USER_AGENT.to_string()),
        }
    }
}

/// Minimal `.env` reader: `KEY=VALUE` lines, `#` comments, optional quotes.
fn read_dotenv() -> HashMap<String, String> {
    for candidate in [Path::new(".env"), Path::new("../.env")] {
        let Ok(content) = std::fs::read_to_string(candidate) else {
            continue;
        };
        let mut values = HashMap::new();
        for raw in content.lines() {
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let Some((key, value)) = line.split_once('=') else {
                continue;
            };
            let value = value.trim().trim_matches('"').trim_matches('\'');
            values.insert(key.trim().to_string(), value.to_string());
        }
        return values;
    }
    HashMap::new()
}
