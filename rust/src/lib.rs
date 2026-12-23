//! Async Rust client for the DrugEye ASP.NET WebForms search site.
//!
//! Reverse-engineered from:
//! `http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx`
//!
//! The client reproduces the browser's form postbacks (hidden `__VIEWSTATE`,
//! `__VIEWSTATEGENERATOR` and `__EVENTVALIDATION` fields) and parses the HTML
//! responses into typed records. It is a port of the verified Python client in
//! `../api_client.py` using reqwest 0.13.
//!
//! Site quirks handled here:
//! - intermittent connection/read timeouts -> retries with backoff
//! - a browser-like `Accept: text/html,...` header makes the site hang -> send `*/*`
//! - `?gname=` pages return data only once per fresh cookie session -> new client per attempt
//! - HTTPS certificate does not match the hostname -> HTTP by default, opt-in `verify_tls = false`

use std::collections::HashMap;
use std::fmt;
use std::path::Path;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, ACCEPT_LANGUAGE, ORIGIN, REFERER};
use reqwest::{Client, Method, Url};
use scraper::{ElementRef, Html, Selector};

pub const DEFAULT_BASE_URL: &str = "http://www.drugeye.pharorg.com/drugeyeapp/android-search";
pub const DEFAULT_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) \
AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const SEARCH_PAGE: &str = "drugeye-android-live-go.aspx";
const DETAILS_PAGE: &str = "apiforus/gi.aspx";
const SHOW_IMAGE_PAGE: &str = "drugeye-show-image.aspx";

/// `(button key, posted field name, posted value)` pairs observed in the page.
const BUTTONS: &[(&str, &str, &str)] = &[
    ("search", "b1", "search"),
    ("ex", "BtnSearchEx", "Ex"),
    ("g", "BG", "G"),
    ("p", "BP", "P"),
    ("ph", "Button1", "PH"),
    ("help", "BtnHelp", "H"),
];

/// Errors returned by the DrugEye client.
#[derive(Debug, thiserror::Error)]
pub enum DrugEyeError {
    #[error("HTTP error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("invalid URL: {0}")]
    Url(String),
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("failed to extract ASP.NET __VIEWSTATE from the search page")]
    MissingViewState,
}

pub type Result<T> = std::result::Result<T, DrugEyeError>;

// ---------------------------------------------------------------------------
// Data models
// ---------------------------------------------------------------------------

/// A single drug row from a search or gname results table.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DrugRecord {
    pub name: String,
    pub price: Option<String>,
    pub generic: Option<String>,
    pub category: Option<String>,
    pub manufacturer: Option<String>,
    /// Numeric id used by the `geno` / `alto` / image endpoints.
    pub gname: Option<String>,
    /// Title passed to `gi.aspx?passed=`.
    pub more_title: Option<String>,
    /// Short name used by the page's image search.
    pub image_hint: Option<String>,
    pub more_url: Option<String>,
    pub similars_url: Option<String>,
    pub alternatives_url: Option<String>,
    pub image_url: Option<String>,
    pub show_image_url: Option<String>,
}

impl DrugRecord {
    /// Numeric part of `price` (for example `"27L.E"` -> `27.0`).
    #[must_use]
    pub fn price_number(&self) -> Option<f64> {
        parse_leading_number(self.price.as_deref()?)
    }
}

/// Fields from the `apiforus/gi.aspx?passed=<drug name>` details page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DrugDetails {
    pub name: Option<String>,
    pub price: Option<String>,
    pub description: Option<String>,
    pub category: Option<String>,
    pub source_url: String,
    pub raw_html_length: usize,
}

impl DrugDetails {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.name.is_none()
            && self.price.is_none()
            && self.description.is_none()
            && self.category.is_none()
    }

    #[must_use]
    pub fn price_number(&self) -> Option<f64> {
        parse_leading_number(self.price.as_deref()?)
    }
}

/// Custom image page information for a numeric `gname`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageInfo {
    pub gname: String,
    pub image_name: String,
    pub image_url: String,
    pub show_image_url: String,
    pub rendered_src: Option<String>,
    pub exists: Option<bool>,
}

/// Client configuration (environment and `.env` aware).
#[derive(Debug, Clone)]
pub struct DrugEyeConfig {
    pub base_url: String,
    pub timeout: Duration,
    pub connect_timeout: Duration,
    pub max_attempts: u32,
    pub retry_backoff: Duration,
    pub verify_tls: bool,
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
                .filter(|v| !v.trim().is_empty())
                .or_else(|| dotenv.get(key).cloned())
                .filter(|v| !v.trim().is_empty())
        };
        let float = |key: &str, default: f64| -> f64 {
            get(key)
                .and_then(|v| v.trim().parse::<f64>().ok())
                .filter(|v| v.is_finite() && *v > 0.0)
                .unwrap_or(default)
        };
        let secs = |value: f64| Duration::from_secs_f64(value);

        let timeout_secs = float("DRUGEYE_TIMEOUT", 20.0);
        let connect_secs = 8.0_f64.min(timeout_secs);
        let max_attempts = get("DRUGEYE_MAX_ATTEMPTS")
            .and_then(|v| v.trim().parse::<u32>().ok())
            .filter(|v| *v >= 1)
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
                .trim_end_matches('/')
                .to_string(),
            timeout: secs(timeout_secs),
            connect_timeout: secs(connect_secs),
            max_attempts,
            retry_backoff: secs(0.8),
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

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

struct RequestSpec<'a> {
    method: Method,
    url: Url,
    form: Option<&'a [(String, String)]>,
    referer: Option<&'a str>,
    origin: Option<&'a str>,
}

/// Client for the DrugEye ASP.NET WebForms search application.
pub struct DrugEyeClient {
    config: DrugEyeConfig,
    client: Client,
    hidden_fields: HashMap<String, String>,
}

impl fmt::Debug for DrugEyeClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DrugEyeClient")
            .field("config", &self.config)
            .field("hidden_field_count", &self.hidden_fields.len())
            .finish()
    }
}

impl DrugEyeClient {
    /// Build a client from environment variables / `.env` / defaults.
    pub fn new() -> Result<Self> {
        Self::with_config(DrugEyeConfig::from_env())
    }

    /// Build a client with explicit configuration.
    pub fn with_config(mut config: DrugEyeConfig) -> Result<Self> {
        config.base_url = config.base_url.trim().trim_end_matches('/').to_string();
        let client = build_http_client(&config)?;
        Ok(Self {
            config,
            client,
            hidden_fields: HashMap::new(),
        })
    }

    #[must_use]
    pub fn base_url(&self) -> &str {
        &self.config.base_url
    }

    #[must_use]
    pub fn config(&self) -> &DrugEyeConfig {
        &self.config
    }

    fn search_page_url(&self) -> String {
        format!("{}/{}", self.config.base_url, SEARCH_PAGE)
    }

    fn origin(&self) -> String {
        Url::parse(&self.config.base_url)
            .map(|url| format!("{}://{}", url.scheme(), url.authority()))
            .unwrap_or_else(|_| "http://www.drugeye.pharorg.com".to_string())
    }

    async fn ensure_session(&mut self, force: bool) -> Result<()> {
        if !self.hidden_fields.is_empty() && !force {
            return Ok(());
        }
        let page_url = self.search_page_url();
        let url = Url::parse(&page_url).map_err(|e| DrugEyeError::Url(e.to_string()))?;
        let html = self
            .request(RequestSpec {
                method: Method::GET,
                url,
                form: None,
                referer: None,
                origin: None,
            })
            .await?;
        let hidden = extract_hidden_fields(&html);
        if !hidden.contains_key("__VIEWSTATE") {
            return Err(DrugEyeError::MissingViewState);
        }
        self.hidden_fields = hidden;
        Ok(())
    }

    async fn send_once(&self, client: &Client, spec: &RequestSpec<'_>) -> Result<String> {
        let mut builder = client.request(spec.method.clone(), spec.url.clone());
        if let Some(referer) = spec.referer {
            builder = builder.header(REFERER, referer);
        }
        if let Some(origin) = spec.origin {
            builder = builder.header(ORIGIN, origin);
        }
        if let Some(form) = spec.form {
            builder = builder.form(form);
        }
        let response = builder.send().await?.error_for_status()?;
        let bytes = response.bytes().await?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    async fn request_with_client(&self, client: &Client, spec: &RequestSpec<'_>) -> Result<String> {
        let mut last_error: Option<DrugEyeError> = None;
        for attempt in 1..=self.config.max_attempts {
            match self.send_once(client, spec).await {
                Ok(body) => return Ok(body),
                Err(error) => {
                    last_error = Some(error);
                    if attempt < self.config.max_attempts {
                        let delay = self.config.retry_backoff.mul_f64(f64::from(attempt));
                        tokio::time::sleep(delay).await;
                    }
                }
            }
        }
        Err(last_error.unwrap_or_else(|| {
            DrugEyeError::InvalidInput("no request attempts were made".to_string())
        }))
    }

    async fn request(&self, spec: RequestSpec<'_>) -> Result<String> {
        self.request_with_client(&self.client, &spec).await
    }

    // ---- Public API --------------------------------------------------------

    /// Search for drugs by name.
    ///
    /// Buttons: `search` (default), `ex`, `g` (generic search, up to 100
    /// results), `p`, `ph`, `help`. English names return matching results;
    /// Arabic terms round-trip as UTF-8 but are not matched by the site.
    pub async fn search(&mut self, term: &str, button: &str) -> Result<Vec<DrugRecord>> {
        if term.trim().is_empty() {
            return Err(DrugEyeError::InvalidInput(
                "search term must not be empty".to_string(),
            ));
        }
        let key = button.trim().to_ascii_lowercase();
        let Some(&(_, field_name, field_value)) = BUTTONS.iter().find(|(name, _, _)| *name == key)
        else {
            let names: Vec<&str> = BUTTONS.iter().map(|(name, _, _)| *name).collect();
            return Err(DrugEyeError::InvalidInput(format!(
                "unknown button {button:?}; choose from: {}",
                names.join(", ")
            )));
        };

        self.ensure_session(false).await?;

        let mut form: Vec<(String, String)> = self
            .hidden_fields
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        form.push(("ttt".to_string(), term.to_string()));
        if !self.hidden_fields.contains_key("TttHelper") {
            form.push(("TttHelper".to_string(), "drug eye welcome you".to_string()));
        }
        form.push((field_name.to_string(), field_value.to_string()));

        let page_url = self.search_page_url();
        let url = Url::parse(&page_url).map_err(|e| DrugEyeError::Url(e.to_string()))?;
        let origin = self.origin();
        let html = self
            .request(RequestSpec {
                method: Method::POST,
                url,
                form: Some(&form),
                referer: Some(&page_url),
                origin: Some(&origin),
            })
            .await?;

        let new_hidden = extract_hidden_fields(&html);
        if new_hidden.contains_key("__VIEWSTATE") {
            self.hidden_fields = new_hidden;
        }
        Ok(parse_search_results(&html, &self.config.base_url))
    }

    /// Fetch the "more" details page (`apiforus/gi.aspx?passed=<name>`).
    pub async fn get_details(&self, drug_name: &str) -> Result<DrugDetails> {
        if drug_name.trim().is_empty() {
            return Err(DrugEyeError::InvalidInput(
                "drug_name must not be empty".to_string(),
            ));
        }
        let url = url_with_query(
            &self.config.base_url,
            DETAILS_PAGE,
            &[("passed", drug_name)],
        )?;
        let page_url = self.search_page_url();
        let html = self
            .request(RequestSpec {
                method: Method::GET,
                url: Url::parse(&url).map_err(|e| DrugEyeError::Url(e.to_string()))?,
                form: None,
                referer: Some(&page_url),
                origin: None,
            })
            .await?;
        Ok(parse_details(&html, &url))
    }

    /// Fetch details using a result's `more_title`, falling back to its name.
    pub async fn get_details_for_record(&self, record: &DrugRecord) -> Result<DrugDetails> {
        let key = record
            .more_title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or(&record.name);
        self.get_details(key).await
    }

    /// Fetch a `?gname=<code>geno|alto` page (similars / alternatives).
    ///
    /// Each attempt uses a fresh HTTP client (fresh cookie jar), because the
    /// site returns an empty table on a repeated `gname` request in one session.
    pub async fn fetch_gname_page(
        &self,
        gname: &str,
        kind: &str,
        attempts: usize,
    ) -> Result<Vec<DrugRecord>> {
        let kind = kind.trim().to_ascii_lowercase();
        if kind != "geno" && kind != "alto" {
            return Err(DrugEyeError::InvalidInput(
                "kind must be 'geno' or 'alto'".to_string(),
            ));
        }
        let code = gname.trim();
        if code.is_empty() {
            return Err(DrugEyeError::InvalidInput(
                "gname must not be empty".to_string(),
            ));
        }
        let value = format!("{code}{kind}");
        let url = url_with_query(&self.config.base_url, SEARCH_PAGE, &[("gname", &value)])?;
        let url = Url::parse(&url).map_err(|e| DrugEyeError::Url(e.to_string()))?;
        let page_url = self.search_page_url();

        let mut last_records = Vec::new();
        let total_attempts = attempts.max(1);
        for attempt in 1..=total_attempts {
            let fresh_client = build_http_client(&self.config)?;
            let html = self
                .request_with_client(
                    &fresh_client,
                    &RequestSpec {
                        method: Method::GET,
                        url: url.clone(),
                        form: None,
                        referer: Some(&page_url),
                        origin: None,
                    },
                )
                .await?;
            last_records = parse_search_results(&html, &self.config.base_url);
            if !last_records.is_empty() {
                return Ok(last_records);
            }
            if attempt < total_attempts {
                tokio::time::sleep(Duration::from_millis(700 * attempt as u64)).await;
            }
        }
        Ok(last_records)
    }

    /// Drugs sharing the same generic group (`?gname=<code>geno`).
    pub async fn get_similars(&self, gname: &str) -> Result<Vec<DrugRecord>> {
        self.fetch_gname_page(gname, "geno", 2).await
    }

    /// Alternative drugs for a gname (`?gname=<code>alto`).
    pub async fn get_alternatives(&self, gname: &str) -> Result<Vec<DrugRecord>> {
        self.fetch_gname_page(gname, "alto", 2).await
    }

    /// Image URLs for a numeric `gname`, optionally checking the `.jpg` with HEAD.
    pub async fn get_image_info(&self, gname: &str, check_exists: bool) -> Result<ImageInfo> {
        let code = gname.trim();
        let image_name = compute_image_name(code)?;
        let image_url = build_image_url(code, &self.config.base_url)?;
        let page_base = format!("{}/{}", self.config.base_url, SHOW_IMAGE_PAGE);
        let show_image_url = url_with_query(
            &self.config.base_url,
            SHOW_IMAGE_PAGE,
            &[("gname", &image_name)],
        )?;
        let page_url = Url::parse(&page_base).map_err(|e| DrugEyeError::Url(e.to_string()))?;

        let mut info = ImageInfo {
            gname: code.to_string(),
            image_name,
            image_url,
            show_image_url,
            rendered_src: None,
            exists: None,
        };

        if let Ok(html) = self
            .request(RequestSpec {
                method: Method::GET,
                url: page_url.clone(),
                form: None,
                referer: Some(&self.search_page_url()),
                origin: None,
            })
            .await
        {
            let doc = Html::parse_document(&html);
            if let Ok(sel) = Selector::parse("img") {
                if let Some(img) = doc.select(&sel).next() {
                    if let Some(src) = img.value().attr("src") {
                        info.rendered_src = page_url.join(src).ok().map(|u| u.to_string());
                    }
                }
            }
        }

        if check_exists {
            info.exists = Some(match self.client.head(&info.image_url).send().await {
                Ok(resp) => resp.status().is_success(),
                Err(_) => false,
            });
        }
        Ok(info)
    }
}

fn build_http_client(config: &DrugEyeConfig) -> Result<Client> {
    let mut headers = HeaderMap::new();
    // The site hangs on browser-style "Accept: text/html,..." requests.
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    headers.insert(
        ACCEPT_LANGUAGE,
        HeaderValue::from_static("en-US,en;q=0.9,ar;q=0.8"),
    );
    let user_agent = HeaderValue::from_str(&config.user_agent).map_err(|e| {
        DrugEyeError::InvalidInput(format!("invalid DRUGEYE_USER_AGENT header value: {e}"))
    })?;
    headers.insert(reqwest::header::USER_AGENT, user_agent);

    let client = Client::builder()
        .cookie_store(true)
        .timeout(config.timeout)
        .connect_timeout(config.connect_timeout)
        .danger_accept_invalid_certs(!config.verify_tls)
        .default_headers(headers)
        .build()?;
    Ok(client)
}

// ---------------------------------------------------------------------------
// Pure parsing helpers (also usable offline in tests)
// ---------------------------------------------------------------------------

fn selector(css: &str) -> Selector {
    Selector::parse(css).expect("static CSS selector must be valid")
}

/// Return all `<input type="hidden">` name/value pairs from a page.
#[must_use]
pub fn extract_hidden_fields(html: &str) -> HashMap<String, String> {
    let doc = Html::parse_document(html);
    let sel = selector("input[type=\"hidden\"]");
    let mut fields = HashMap::new();
    for input in doc.select(&sel) {
        if let Some(name) = input.value().attr("name") {
            let value = input.value().attr("value").unwrap_or("").to_string();
            fields.insert(name.to_string(), value);
        }
    }
    fields
}

fn collect_text(element: &ElementRef<'_>, out: &mut String) {
    for node in element.descendants() {
        if let Some(text) = node.value().as_text() {
            out.push_str(text);
        } else if let Some(child) = ElementRef::wrap(node) {
            if child.value().name() == "br" {
                out.push('\n');
            }
        }
    }
}

fn raw_text(element: &ElementRef<'_>) -> String {
    let mut out = String::new();
    collect_text(element, &mut out);
    out
}

/// Single-line cell text: all whitespace collapsed and trimmed.
fn clean_cell(element: &ElementRef<'_>) -> String {
    raw_text(element)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Multi-line text: per-line whitespace collapsed, blank lines collapsed.
fn clean_text(element: &ElementRef<'_>) -> String {
    let raw = raw_text(element);
    let mut lines: Vec<String> = Vec::new();
    for line in raw.lines() {
        let collapsed = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.is_empty() && (lines.is_empty() || lines.last().is_some_and(String::is_empty))
        {
            continue;
        }
        lines.push(collapsed);
    }
    while lines.last().is_some_and(String::is_empty) {
        lines.pop();
    }
    lines.join("\n")
}

fn direct_cells<'a>(row: &ElementRef<'a>) -> Vec<ElementRef<'a>> {
    row.children()
        .filter_map(ElementRef::wrap)
        .filter(|child| child.value().name() == "td")
        .collect()
}

fn direct_rows<'a>(table: &ElementRef<'a>) -> Vec<ElementRef<'a>> {
    let row_sel = selector("tr");
    table
        .select(&row_sel)
        .filter(|row| {
            !row.ancestors().any(|ancestor| {
                ElementRef::wrap(ancestor).is_some_and(|el| {
                    el.value().name() == "table" && el.value().classes().any(|c| c == "opto")
                })
            })
        })
        .collect()
}

fn assign_details(record: &mut DrugRecord, details: &[String]) {
    record.generic = details.first().cloned();
    record.category = details.get(1).cloned();
    record.manufacturer = details.get(2).cloned();
}

fn attach_options(record: &mut DrugRecord, options_cell: &ElementRef<'_>) {
    let title_of = |class_css: &str| -> Option<String> {
        let sel = selector(class_css);
        options_cell
            .select(&sel)
            .next()
            .and_then(|el| el.value().attr("title"))
            .map(|title| title.trim().to_string())
            .filter(|title| !title.is_empty())
    };
    record.gname = title_of("td.geno").or_else(|| title_of("td.alto"));
    record.more_title = title_of("td.moro");
    record.image_hint = title_of("td.imigo");
}

fn build_url(base_url: &str, path: &str) -> Result<Url> {
    Url::parse(&format!("{}/{}", base_url.trim_end_matches('/'), path))
        .map_err(|e| DrugEyeError::Url(format!("{base_url}/{path}: {e}")))
}

fn url_with_query(base_url: &str, path: &str, pairs: &[(&str, &str)]) -> Result<String> {
    let mut url = build_url(base_url, path)?;
    {
        let mut query = url.query_pairs_mut();
        for (key, value) in pairs {
            query.append_pair(key, value);
        }
    }
    Ok(url.to_string())
}

fn enrich_record(record: &mut DrugRecord, base_url: &str) {
    if let Some(more_title) = record.more_title.as_deref() {
        record.more_url = url_with_query(base_url, DETAILS_PAGE, &[("passed", more_title)]).ok();
    }
    if let Some(gname) = record.gname.as_deref() {
        record.similars_url =
            url_with_query(base_url, SEARCH_PAGE, &[("gname", &format!("{gname}geno"))]).ok();
        record.alternatives_url =
            url_with_query(base_url, SEARCH_PAGE, &[("gname", &format!("{gname}alto"))]).ok();
        if let Ok(image_name) = compute_image_name(gname) {
            record.image_url = build_image_url(gname, base_url).ok();
            record.show_image_url =
                url_with_query(base_url, SHOW_IMAGE_PAGE, &[("gname", &image_name)]).ok();
        }
    }
}

/// Compute the custom image id used by the page's JavaScript:
/// `image_id = gname * gname * 18 + 12131415`.
pub fn compute_image_name(gname: &str) -> Result<String> {
    let n: u128 = gname
        .trim()
        .parse()
        .map_err(|_| DrugEyeError::InvalidInput(format!("gname is not numeric: {gname:?}")))?;
    Ok((n * n * 18 + 12_131_415).to_string())
}

/// Build the direct custom-image URL: `<origin>/drugeye_custom_images/<id>.jpg`.
pub fn build_image_url(gname: &str, base_url: &str) -> Result<String> {
    let image_name = compute_image_name(gname)?;
    let parsed = Url::parse(base_url).map_err(|e| DrugEyeError::Url(format!("{base_url}: {e}")))?;
    let mut origin = format!("{}://{}", parsed.scheme(), parsed.host_str().unwrap_or(""));
    if let Some(port) = parsed.port() {
        origin.push_str(&format!(":{port}"));
    }
    Ok(format!("{origin}/drugeye_custom_images/{image_name}.jpg"))
}

/// Parse a `<table id="MyTable">` results table into records.
#[must_use]
pub fn parse_search_results(html: &str, base_url: &str) -> Vec<DrugRecord> {
    let doc = Html::parse_document(html);
    let table_sel = selector("table#MyTable");
    let Some(table) = doc.select(&table_sel).next() else {
        return Vec::new();
    };

    let opto_sel = selector("table.opto");
    let mut records: Vec<DrugRecord> = Vec::new();
    let mut current: Option<DrugRecord> = None;
    let mut details: Vec<String> = Vec::new();

    let finish = |records: &mut Vec<DrugRecord>,
                  current: &mut Option<DrugRecord>,
                  details: &mut Vec<String>| {
        if let Some(mut record) = current.take() {
            assign_details(&mut record, details);
            enrich_record(&mut record, base_url);
            if !record.name.is_empty() {
                records.push(record);
            }
        }
        details.clear();
    };

    for row in direct_rows(&table) {
        let cells = direct_cells(&row);
        if cells.is_empty() {
            continue;
        }
        if cells.len() >= 2 {
            let name = clean_cell(&cells[0]);
            let price = clean_cell(&cells[1]);
            if name.is_empty() {
                continue;
            }
            finish(&mut records, &mut current, &mut details);
            current = Some(DrugRecord {
                name,
                price: if price.is_empty() { None } else { Some(price) },
                ..DrugRecord::default()
            });
        } else if let Some(record) = current.as_mut() {
            let cell = cells[0];
            if cell.select(&opto_sel).next().is_some() {
                attach_options(record, &cell);
                finish(&mut records, &mut current, &mut details);
            } else {
                let text = clean_cell(&cell);
                if !text.is_empty() {
                    details.push(text);
                }
            }
        }
    }
    finish(&mut records, &mut current, &mut details);
    records
}

/// Parse the `apiforus/gi.aspx` details page.
#[must_use]
pub fn parse_details(html: &str, source_url: &str) -> DrugDetails {
    let doc = Html::parse_document(html);
    let table_sel = selector("table#MyTable");
    let mut name: Option<String> = None;
    let mut price: Option<String> = None;
    let mut values: Vec<String> = Vec::new();

    if let Some(table) = doc.select(&table_sel).next() {
        for row in direct_rows(&table) {
            let cells = direct_cells(&row);
            if cells.len() >= 2 && name.is_none() && values.is_empty() {
                let n = clean_cell(&cells[0]);
                let p = clean_cell(&cells[1]);
                if !n.is_empty() {
                    name = Some(n);
                }
                if !p.is_empty() {
                    price = Some(p);
                }
            } else if cells.len() == 1 {
                let text = clean_text(&cells[0]);
                if !text.is_empty() {
                    values.push(text);
                }
            }
        }
    }

    let mut category: Option<String> = None;
    if let Some(last) = values.last() {
        if last.chars().count() < 80 && !last.contains('\n') {
            category = values.pop();
        }
    }
    let description = {
        let joined = values
            .iter()
            .filter(|part| !part.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join("\n\n");
        if joined.trim().is_empty() {
            None
        } else {
            Some(joined.trim().to_string())
        }
    };

    DrugDetails {
        name,
        price,
        description,
        category,
        source_url: source_url.to_string(),
        raw_html_length: html.len(),
    }
}

fn parse_leading_number(text: &str) -> Option<f64> {
    let start = text.find(|c: char| c.is_ascii_digit())?;
    let rest = &text[start..];
    let end = rest
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(rest.len());
    rest[..end].parse::<f64>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn price_number_extracts_numeric_part() {
        let mut record = DrugRecord {
            price: Some("27L.E".to_string()),
            ..Default::default()
        };
        assert_eq!(record.price_number(), Some(27.0));
        record.price = Some("1.5".to_string());
        assert_eq!(record.price_number(), Some(1.5));
        record.price = None;
        assert_eq!(record.price_number(), None);
    }

    #[test]
    fn selectors_are_valid() {
        for css in [
            "input[type=\"hidden\"]",
            "tr",
            "td",
            "table#MyTable",
            "table.opto",
            "td.geno",
            "td.alto",
            "td.moro",
            "td.imigo",
            "img",
        ] {
            let _ = selector(css);
        }
    }
}
