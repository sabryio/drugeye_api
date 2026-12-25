//! HTTP + HTML adapter implementing the [`DrugCatalog`] application port.

use std::collections::HashMap;
use std::time::Duration;

use crate::application::ports::DrugCatalog;
use crate::application::queries::SearchQuery;
use crate::domain::{
    details_url, gname_page_url, normalize_base_url, origin_of, search_page_url, DrugDetails,
    DrugEyeError, DrugName, DrugRecord, Gname, GnameKind, ImageInfo, Result,
};
use crate::infrastructure::http::{
    HttpMethod, HttpRequest, HttpTransport, ReqwestTransport, RetryObserver,
};
use crate::infrastructure::parser::DrugEyeHtmlParser;
use crate::infrastructure::settings::DrugEyeConfig;

const GNAME_ATTEMPTS: usize = 2;
const GNAME_RETRY_DELAY: Duration = Duration::from_millis(700);

/// `reqwest` + `scraper` adapter for the DrugEye ASP.NET site.
///
/// The adapter keeps the ASP.NET session cookies and hidden form fields for
/// `search`; `gname` pages are fetched with a fresh session per attempt
/// because the site returns an empty table on repeated `gname` requests within
/// one session. Instances are not thread-safe.
pub struct RequestsDrugCatalog<T: HttpTransport = ReqwestTransport> {
    config: DrugEyeConfig,
    base_url: String,
    transport: T,
    parser: DrugEyeHtmlParser,
    session: Option<T::Session>,
    hidden_fields: HashMap<String, String>,
    gname_attempts: usize,
    gname_retry_delay: Duration,
}

impl RequestsDrugCatalog<ReqwestTransport> {
    /// Build a gateway from validated configuration with the real transport.
    pub fn new(config: DrugEyeConfig) -> Result<Self> {
        let transport = ReqwestTransport::new(&config)?;
        Self::with_transport(config, transport)
    }
}

impl<T: HttpTransport> RequestsDrugCatalog<T> {
    /// Build a gateway with an injected transport (tests use a fake).
    pub fn with_transport(mut config: DrugEyeConfig, transport: T) -> Result<Self> {
        config.base_url = normalize_base_url(&config.base_url)?;
        let base_url = config.base_url.clone();
        Ok(Self {
            config,
            base_url,
            transport,
            parser: DrugEyeHtmlParser,
            session: None,
            hidden_fields: HashMap::new(),
            gname_attempts: GNAME_ATTEMPTS,
            gname_retry_delay: GNAME_RETRY_DELAY,
        })
    }

    /// Override the delay between empty `gname` page attempts.
    #[must_use]
    pub const fn with_gname_retry_delay(mut self, delay: Duration) -> Self {
        self.gname_retry_delay = delay;
        self
    }

    /// Install a callback that observes per-attempt HTTP retry progress.
    #[must_use]
    pub fn with_retry_observer(mut self, observer: RetryObserver) -> Self {
        self.transport.set_retry_observer(observer);
        self
    }

    /// Override how many fresh sessions are tried for `gname` pages.
    #[must_use]
    pub fn with_gname_attempts(mut self, attempts: usize) -> Self {
        self.gname_attempts = attempts.max(1);
        self
    }

    /// Normalized base URL of the Android search application.
    #[must_use]
    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    /// Effective configuration (with normalized `base_url`).
    #[must_use]
    pub const fn config(&self) -> &DrugEyeConfig {
        &self.config
    }

    fn session(&self) -> Result<&T::Session> {
        self.session
            .as_ref()
            .ok_or_else(|| DrugEyeError::invalid_input("HTTP session was not initialized"))
    }

    fn ensure_http_session(&mut self) -> Result<()> {
        if self.session.is_none() {
            self.session = Some(self.transport.new_session()?);
        }
        Ok(())
    }

    async fn ensure_search_session(&mut self, operation: &'static str) -> Result<()> {
        if !self.hidden_fields.is_empty() {
            return Ok(());
        }
        self.ensure_http_session()?;
        let page = search_page_url(&self.base_url)?;
        let response = self
            .transport
            .request(
                self.session()?,
                &HttpRequest {
                    operation,
                    method: HttpMethod::Get,
                    url: page.clone(),
                    form: None,
                    referer: None,
                    origin: None,
                },
            )
            .await?;
        let hidden = self.parser.parse_hidden_fields(&response.body);
        if !hidden.contains_key("__VIEWSTATE") {
            return Err(DrugEyeError::missing_view_state(page));
        }
        self.hidden_fields = hidden;
        Ok(())
    }

    /// Fetch a `geno` / `alto` page using a fresh cookie session per attempt.
    ///
    /// The site returns an empty results table on repeated `gname` requests
    /// within one session, so each attempt creates a new session and retries
    /// with linear backoff while the table stays empty.
    pub async fn fetch_gname_page(
        &mut self,
        gname: &Gname,
        kind: GnameKind,
        attempts: usize,
    ) -> Result<Vec<DrugRecord>> {
        let url = gname_page_url(&self.base_url, gname, kind)?;
        let page = search_page_url(&self.base_url)?;
        let operation = match kind {
            GnameKind::Geno => "get_similars",
            GnameKind::Alto => "get_alternatives",
        };
        let total_attempts = attempts.max(1);
        let mut last_records: Vec<DrugRecord> = Vec::new();

        for attempt in 1..=total_attempts {
            let session = self.transport.new_session()?;
            let response = self
                .transport
                .request(
                    &session,
                    &HttpRequest {
                        operation,
                        method: HttpMethod::Get,
                        url: url.clone(),
                        form: None,
                        referer: Some(page.clone()),
                        origin: None,
                    },
                )
                .await?;
            last_records = self.parser.search_results(&response.body, &self.base_url);
            if !last_records.is_empty() {
                return Ok(last_records);
            }
            if attempt < total_attempts {
                let delay = self.gname_retry_delay.mul_f64(attempt as f64);
                if !delay.is_zero() {
                    tokio::time::sleep(delay).await;
                }
            }
        }
        Ok(last_records)
    }
}

impl<T: HttpTransport> DrugCatalog for RequestsDrugCatalog<T> {
    async fn search(&mut self, query: &SearchQuery) -> Result<Vec<DrugRecord>> {
        self.ensure_search_session("search").await?;

        let (field_name, field_value) = query.button().posted_field();
        let mut form: Vec<(String, String)> = self
            .hidden_fields
            .iter()
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect();
        form.push(("ttt".to_string(), query.term().to_string()));
        if !self.hidden_fields.contains_key("TttHelper") {
            form.push(("TttHelper".to_string(), "drug eye welcome you".to_string()));
        }
        form.push((field_name.to_string(), field_value.to_string()));

        let page_url = search_page_url(&self.base_url)?;
        let origin = origin_of(&self.base_url)?;
        let response = self
            .transport
            .request(
                self.session()?,
                &HttpRequest {
                    operation: "search",
                    method: HttpMethod::Post,
                    url: page_url.clone(),
                    form: Some(form),
                    referer: Some(page_url),
                    origin: Some(origin),
                },
            )
            .await?;

        let refreshed = self.parser.parse_hidden_fields(&response.body);
        if refreshed.contains_key("__VIEWSTATE") {
            self.hidden_fields = refreshed;
        }
        Ok(self.parser.search_results(&response.body, &self.base_url))
    }

    async fn get_details(&mut self, drug_name: &DrugName) -> Result<DrugDetails> {
        let url = details_url(&self.base_url, drug_name)?;
        let page = search_page_url(&self.base_url)?;
        self.ensure_http_session()?;
        let response = self
            .transport
            .request(
                self.session()?,
                &HttpRequest {
                    operation: "get_details",
                    method: HttpMethod::Get,
                    url: url.clone(),
                    form: None,
                    referer: Some(page),
                    origin: None,
                },
            )
            .await?;
        let source_url = if response.final_url.is_empty() {
            url.as_str()
        } else {
            response.final_url.as_str()
        };
        Ok(self.parser.details(&response.body, source_url))
    }

    async fn get_similars(&mut self, gname: &Gname) -> Result<Vec<DrugRecord>> {
        let attempts = self.gname_attempts;
        Self::fetch_gname_page(self, gname, GnameKind::Geno, attempts).await
    }

    async fn get_alternatives(&mut self, gname: &Gname) -> Result<Vec<DrugRecord>> {
        let attempts = self.gname_attempts;
        Self::fetch_gname_page(self, gname, GnameKind::Alto, attempts).await
    }

    async fn fetch_gname_page(
        &mut self,
        gname: &Gname,
        kind: GnameKind,
        attempts: usize,
    ) -> Result<Vec<DrugRecord>> {
        Self::fetch_gname_page(self, gname, kind, attempts).await
    }

    async fn get_image_info(&mut self, gname: &Gname, check_exists: bool) -> Result<ImageInfo> {
        let mut info = ImageInfo::new(gname, &self.base_url)?;
        let show_url = info.show_image_url().to_string();
        let page = search_page_url(&self.base_url)?;
        self.ensure_http_session()?;

        let show_request = HttpRequest {
            operation: "get_image_info",
            method: HttpMethod::Get,
            url: show_url.clone(),
            form: None,
            referer: Some(page),
            origin: None,
        };
        if let Ok(response) = self.transport.request(self.session()?, &show_request).await {
            let source_url = if response.final_url.is_empty() {
                show_url.as_str()
            } else {
                response.final_url.as_str()
            };
            info = info.with_rendered_src(self.parser.image_src(&response.body, source_url));
        }

        if check_exists {
            let exists = self.transport.exists(info.image_url()).await;
            info = info.with_exists(exists);
        }
        Ok(info)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infrastructure::http::HttpResponse;
    use std::collections::VecDeque;
    use std::sync::Mutex;

    const SEARCH_PAGE_HTML: &str = concat!(
        "<html><body>",
        "<input type=\"hidden\" name=\"__VIEWSTATE\" value=\"VS\" />",
        "<input type=\"hidden\" name=\"__EVENTVALIDATION\" value=\"EV\" />",
        "</body></html>"
    );
    const RESULT_HTML: &str = concat!(
        "<table id=\"MyTable\">",
        "<tr><td>TEST DRUG</td><td>12</td></tr>",
        "<tr><td>GENERIC</td></tr>",
        "<tr><td>analgesic</td></tr>",
        "<tr><td>ACME</td></tr>",
        "<tr><td><table class=\"opto\"><tr>",
        "<td class=\"geno\" title=\"42\">similars</td>",
        "<td class=\"moro\" title=\"TEST DRUG\">more</td>",
        "<td class=\"imigo\" title=\"HINT\">images</td>",
        "</tr></table></td></tr>",
        "</table>"
    );

    struct FakeTransport {
        state: Mutex<FakeState>,
    }

    struct FakeState {
        next_session: u32,
        session_ids: Vec<u32>,
        requests: Vec<(u32, HttpRequest)>,
        responses: VecDeque<Result<HttpResponse>>,
    }

    impl FakeTransport {
        fn new(responses: Vec<HttpResponse>) -> Self {
            Self {
                state: Mutex::new(FakeState {
                    next_session: 1,
                    session_ids: Vec::new(),
                    requests: Vec::new(),
                    responses: responses.into_iter().map(Ok).collect(),
                }),
            }
        }

        fn session_ids(&self) -> Vec<u32> {
            self.state
                .lock()
                .expect("fake transport mutex poisoned")
                .session_ids
                .clone()
        }

        fn requests(&self) -> Vec<(u32, HttpRequest)> {
            self.state
                .lock()
                .expect("fake transport mutex poisoned")
                .requests
                .clone()
        }
    }

    impl HttpTransport for FakeTransport {
        type Session = u32;

        fn new_session(&self) -> Result<u32> {
            let mut state = self.state.lock().expect("fake transport mutex poisoned");
            let id = state.next_session;
            state.next_session += 1;
            state.session_ids.push(id);
            Ok(id)
        }

        async fn request(&self, session: &u32, request: &HttpRequest) -> Result<HttpResponse> {
            let mut state = self.state.lock().expect("fake transport mutex poisoned");
            state.requests.push((*session, request.clone()));
            state.responses.pop_front().unwrap_or_else(|| {
                Err(DrugEyeError::upstream(
                    &request.url,
                    1,
                    "no scripted fake response",
                ))
            })
        }

        async fn exists(&self, _url: &str) -> bool {
            true
        }
    }

    fn test_config() -> DrugEyeConfig {
        DrugEyeConfig {
            base_url: "http://example.test/app/".to_string(),
            timeout: Duration::from_secs(5),
            connect_timeout: Duration::from_secs(2),
            max_attempts: 1,
            retry_backoff: Duration::from_millis(0),
            verify_tls: true,
            user_agent: "test-agent".to_string(),
        }
    }

    fn response(body: &str) -> HttpResponse {
        HttpResponse {
            body: body.to_string(),
            final_url: String::new(),
            status_code: 200,
        }
    }

    fn catalog(transport: FakeTransport) -> RequestsDrugCatalog<FakeTransport> {
        RequestsDrugCatalog::with_transport(test_config(), transport)
            .expect("catalog")
            .with_gname_retry_delay(Duration::ZERO)
    }

    #[tokio::test]
    async fn search_round_trips_hidden_fields_and_button() {
        let transport = FakeTransport::new(vec![response(SEARCH_PAGE_HTML), response(RESULT_HTML)]);
        let mut gateway = catalog(transport);

        let query = SearchQuery::parse("  paracetamol  ", " G ").expect("query");
        let records = gateway.search(&query).await.expect("search");

        assert_eq!(records.len(), 1);
        assert_eq!(records[0].name(), "TEST DRUG");
        assert_eq!(records[0].price(), Some("12"));
        assert_eq!(records[0].gname().map(Gname::as_str), Some("42"));

        let transport = gateway.transport;
        assert_eq!(transport.session_ids(), vec![1]);
        let requests = transport.requests();
        assert_eq!(requests.len(), 2);

        let (first_session, first) = &requests[0];
        assert_eq!(*first_session, 1);
        assert_eq!(first.method, HttpMethod::Get);
        assert_eq!(
            first.url,
            "http://example.test/app/drugeye-android-live-go.aspx"
        );
        assert!(first.form.is_none());

        let (second_session, second) = &requests[1];
        assert_eq!(*second_session, 1);
        assert_eq!(second.method, HttpMethod::Post);
        assert_eq!(
            second.url,
            "http://example.test/app/drugeye-android-live-go.aspx"
        );
        assert_eq!(second.origin.as_deref(), Some("http://example.test"));
        let form = second.form.as_ref().expect("search form");
        for expected in [
            ("__VIEWSTATE", "VS"),
            ("__EVENTVALIDATION", "EV"),
            ("ttt", "paracetamol"),
            ("TttHelper", "drug eye welcome you"),
            ("BG", "G"),
        ] {
            assert!(
                form.iter()
                    .any(|(key, value)| key == expected.0 && value == expected.1),
                "form missing {expected:?}: {form:?}"
            );
        }
    }

    #[tokio::test]
    async fn gname_retries_with_a_fresh_session() {
        let transport = FakeTransport::new(vec![
            response("<table id=\"MyTable\"></table>"),
            response(RESULT_HTML),
        ]);
        let mut gateway = catalog(transport);

        let records = gateway
            .get_similars(&Gname::parse("42").expect("gname"))
            .await
            .expect("similars");

        assert_eq!(records.len(), 1);
        let transport = gateway.transport;
        assert_eq!(transport.session_ids(), vec![1, 2]);
        let requests = transport.requests();
        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0].0, 1);
        assert_eq!(requests[1].0, 2);
        assert_eq!(
            requests[0].1.url,
            "http://example.test/app/drugeye-android-live-go.aspx?gname=42geno"
        );
        assert_eq!(
            requests[0].1.referer.as_deref(),
            Some("http://example.test/app/drugeye-android-live-go.aspx")
        );
    }

    #[tokio::test]
    async fn gname_honours_the_requested_attempts() {
        let transport = FakeTransport::new(vec![
            response("<table id=\"MyTable\"></table>"),
            response("<table id=\"MyTable\"></table>"),
        ]);
        let mut gateway = catalog(transport);

        let records = gateway
            .fetch_gname_page(&Gname::parse("42").expect("gname"), GnameKind::Alto, 1)
            .await
            .expect("alternatives");

        assert!(records.is_empty());
        let transport = gateway.transport;
        assert_eq!(transport.session_ids(), vec![1]);
        let requests = transport.requests();
        assert_eq!(requests.len(), 1);
        assert_eq!(
            requests[0].1.url,
            "http://example.test/app/drugeye-android-live-go.aspx?gname=42alto"
        );
    }

    #[tokio::test]
    async fn image_info_resolves_rendered_src_and_existence() {
        let show_page_url = "http://example.test/app/drugeye-show-image.aspx?gname=12163167";
        let mut show_response =
            response("<img src=\"../../../drugeye_custom_images/12163167.jpg\">");
        show_response.final_url = show_page_url.to_string();
        let transport = FakeTransport::new(vec![show_response]);
        let mut gateway = catalog(transport);

        let info = gateway
            .get_image_info(&Gname::parse("42").expect("gname"), true)
            .await
            .expect("image info");

        assert_eq!(info.gname().as_str(), "42");
        assert_eq!(info.image_name(), "12163167");
        assert_eq!(
            info.image_url(),
            "http://example.test/drugeye_custom_images/12163167.jpg"
        );
        assert_eq!(info.show_image_url(), show_page_url);
        assert_eq!(
            info.rendered_src(),
            Some("http://example.test/drugeye_custom_images/12163167.jpg")
        );
        assert_eq!(info.exists(), Some(true));
    }

    #[tokio::test]
    async fn search_requires_viewstate() {
        let transport = FakeTransport::new(vec![response("<html>no form</html>")]);
        let mut gateway = catalog(transport);
        let query = SearchQuery::parse("paracetamol", "search").expect("query");

        let error = gateway.search(&query).await.expect_err("missing viewstate");
        match error {
            DrugEyeError::MissingViewState { url } => {
                assert!(url.ends_with("/drugeye-android-live-go.aspx"), "url: {url}");
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }
}
