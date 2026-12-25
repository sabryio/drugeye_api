//! HTTP transport with retries for the unreliable DrugEye host.
//!
//! The transport port is defined here (rather than in the domain) because it
//! is an infrastructure detail shared by the gateway and its test doubles.

use std::sync::Arc;

use reqwest::header::{
    HeaderMap, HeaderValue, ACCEPT, ACCEPT_LANGUAGE, ORIGIN, REFERER, USER_AGENT,
};
use reqwest::{Client, Method};

use crate::domain::{DrugEyeError, Result};
use crate::infrastructure::settings::DrugEyeConfig;

/// HTTP methods used by the DrugEye site.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HttpMethod {
    /// `GET`
    Get,
    /// `POST`
    Post,
}

impl HttpMethod {
    const fn to_reqwest(self) -> Method {
        match self {
            Self::Get => Method::GET,
            Self::Post => Method::POST,
        }
    }
}

/// Owned HTTP request description passed to a transport.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpRequest {
    /// Logical command that triggered this request (for retry progress UI).
    pub operation: &'static str,
    /// HTTP verb.
    pub method: HttpMethod,
    /// Absolute request URL.
    pub url: String,
    /// Optional `application/x-www-form-urlencoded` body fields.
    pub form: Option<Vec<(String, String)>>,
    /// Optional `Referer` header.
    pub referer: Option<String>,
    /// Optional `Origin` header.
    pub origin: Option<String>,
}

/// Decoded HTTP response returned by a transport.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpResponse {
    /// UTF-8 decoded response body.
    pub body: String,
    /// Final URL after redirects.
    pub final_url: String,
    /// HTTP status code.
    pub status_code: u16,
}

/// Progress notification emitted before a failed HTTP attempt is retried.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RetryEvent {
    /// Logical command that triggered the failed request.
    pub operation: &'static str,
    /// Request URL that failed.
    pub url: String,
    /// Attempt number that just failed (1-based).
    pub attempt: u32,
    /// Total attempts configured for this request.
    pub max_attempts: u32,
    /// Backoff delay before the next attempt, in milliseconds.
    pub delay_ms: u64,
    /// Transport error message from the failed attempt.
    pub message: String,
}

/// Callback notified whenever a failed request is scheduled for retry.
pub type RetryObserver = Arc<dyn Fn(RetryEvent) + Send + Sync>;

/// HTTP transport port used by the gateway (implemented by test fakes too).
#[allow(async_fn_in_trait)]
pub trait HttpTransport: Send + Sync {
    /// Per-session state (a cookie-carrying HTTP client in production).
    type Session;

    /// Create a fresh session with cookies and default headers.
    fn new_session(&self) -> Result<Self::Session>;

    /// Send a request with retries and return the decoded response.
    async fn request(&self, session: &Self::Session, request: &HttpRequest)
        -> Result<HttpResponse>;

    /// Return whether `HEAD url` succeeds (used for optional image checks).
    async fn exists(&self, url: &str) -> bool;

    /// Install a callback that observes per-attempt retry progress.
    fn set_retry_observer(&mut self, _observer: RetryObserver) {}
}

/// `reqwest` implementation of [`HttpTransport`].
///
/// Retries transient connection/read/HTTP errors with linear backoff and
/// deliberately sends `Accept: */*` rather than a browser Accept header: the
/// DrugEye host intermittently hangs on browser-style Accept headers.
pub struct ReqwestTransport {
    config: DrugEyeConfig,
    headers: HeaderMap,
    retry_observer: Option<RetryObserver>,
}

impl ReqwestTransport {
    /// Validate headers and prepare the transport from configuration.
    pub fn new(config: &DrugEyeConfig) -> Result<Self> {
        let mut headers = HeaderMap::new();
        // The site hangs on browser-style "Accept: text/html,..." requests.
        headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
        headers.insert(
            ACCEPT_LANGUAGE,
            HeaderValue::from_static("en-US,en;q=0.9,ar;q=0.8"),
        );
        let user_agent = HeaderValue::from_str(&config.user_agent).map_err(|error| {
            DrugEyeError::invalid_input(format!("invalid DRUGEYE_USER_AGENT header value: {error}"))
        })?;
        headers.insert(USER_AGENT, user_agent);
        Ok(Self {
            config: config.clone(),
            headers,
            retry_observer: None,
        })
    }

    fn build_session(&self) -> Result<Client> {
        Client::builder()
            .cookie_store(true)
            .timeout(self.config.timeout)
            .connect_timeout(self.config.connect_timeout)
            .danger_accept_invalid_certs(!self.config.verify_tls)
            .default_headers(self.headers.clone())
            .build()
            .map_err(|error| {
                DrugEyeError::invalid_input(format!("failed to build HTTP client: {error}"))
            })
    }

    async fn send_once(
        &self,
        session: &Client,
        request: &HttpRequest,
    ) -> std::result::Result<HttpResponse, String> {
        let mut builder = session.request(request.method.to_reqwest(), &request.url);
        if let Some(referer) = &request.referer {
            builder = builder.header(REFERER, referer);
        }
        if let Some(origin) = &request.origin {
            builder = builder.header(ORIGIN, origin);
        }
        if let Some(form) = &request.form {
            builder = builder.form(form);
        }
        let response = builder.send().await.map_err(|error| error.to_string())?;
        let status = response.status();
        if !status.is_success() {
            return Err(format!("HTTP {status}"));
        }
        let final_url = response.url().to_string();
        let bytes = response.bytes().await.map_err(|error| error.to_string())?;
        Ok(HttpResponse {
            body: String::from_utf8_lossy(&bytes).into_owned(),
            final_url,
            status_code: status.as_u16(),
        })
    }
}

impl HttpTransport for ReqwestTransport {
    type Session = Client;

    fn new_session(&self) -> Result<Client> {
        self.build_session()
    }

    async fn request(
        &self,
        session: &Self::Session,
        request: &HttpRequest,
    ) -> Result<HttpResponse> {
        let attempts = self.config.max_attempts.max(1);
        let mut last_message = String::new();
        for attempt in 1..=attempts {
            match self.send_once(session, request).await {
                Ok(response) => return Ok(response),
                Err(message) => {
                    last_message = message;
                    if attempt < attempts {
                        let delay = self.config.retry_backoff.mul_f64(f64::from(attempt));
                        if let Some(observer) = &self.retry_observer {
                            observer(RetryEvent {
                                operation: request.operation,
                                url: request.url.clone(),
                                attempt,
                                max_attempts: attempts,
                                delay_ms: u64::try_from(delay.as_millis()).unwrap_or(u64::MAX),
                                message: last_message.clone(),
                            });
                        }
                        if !delay.is_zero() {
                            tokio::time::sleep(delay).await;
                        }
                    }
                }
            }
        }
        Err(DrugEyeError::upstream(
            &request.url,
            attempts,
            if last_message.is_empty() {
                "unknown transport error".to_string()
            } else {
                last_message
            },
        ))
    }

    async fn exists(&self, url: &str) -> bool {
        let Ok(session) = self.build_session() else {
            return false;
        };
        match session.head(url).send().await {
            Ok(response) => response.status().is_success(),
            Err(_) => false,
        }
    }

    fn set_retry_observer(&mut self, observer: RetryObserver) {
        self.retry_observer = Some(observer);
    }
}
