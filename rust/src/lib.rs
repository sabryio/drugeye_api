//! Async Rust client for the DrugEye ASP.NET WebForms search site.
//!
//! Reverse-engineered from:
//! `http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx`
//!
//! The crate follows the same clean architecture as the Python client:
//!
//! - [`domain`]: rich, validated value objects and models plus pure URL
//!   helpers. No I/O or HTTP dependencies.
//! - [`application`]: validated use-case inputs, the [`DrugCatalog`] output
//!   port, and [`DrugEyeService`].
//! - [`infrastructure`]: `reqwest` transport with retries, `scraper` HTML
//!   parser, environment-aware settings, and [`RequestsDrugCatalog`].
//! - [`factory`]: composition root ([`create_client`], [`create_catalog`]).
//! - [`DrugEyeClient`]: backward-compatible convenience facade.
//!
//! Site quirks handled here:
//! - intermittent connection/read timeouts -> retries with backoff
//! - a browser-like `Accept: text/html,...` header makes the site hang -> send `*/*`
//! - `?gname=` pages return data only once per fresh cookie session -> new session per attempt
//! - HTTPS certificate does not match the hostname -> HTTP by default, opt-in `verify_tls = false`

pub mod application;
pub mod cli;
pub mod client;
pub mod domain;
pub mod factory;
pub mod infrastructure;

pub use application::{DrugCatalog, DrugEyeService, SearchQuery};
pub use client::DrugEyeClient;
pub use domain::{
    build_image_url, compute_image_name, details_url, gname_page_url, image_url_for,
    normalize_base_url, origin_of, parse_price_number, search_page_url, show_image_url,
    DrugDetails, DrugEyeError, DrugName, DrugRecord, Gname, GnameKind, ImageInfo, Result,
    SearchButton, CUSTOM_IMAGES_DIR, DEFAULT_BASE_URL, DETAILS_PAGE, SEARCH_PAGE, SHOW_IMAGE_PAGE,
};
pub use factory::{create_catalog, create_catalog_from_env, create_client, create_client_from_env};
pub use infrastructure::{
    extract_hidden_fields, parse_details, parse_search_results, DrugEyeConfig, DrugEyeHtmlParser,
    HttpMethod, HttpRequest, HttpResponse, HttpTransport, RequestsDrugCatalog, ReqwestTransport,
    RetryEvent, RetryObserver, DEFAULT_USER_AGENT,
};
