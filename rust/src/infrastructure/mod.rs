//! Infrastructure layer: settings, HTTP transport, HTML parser, and gateway.

pub mod gateway;
pub mod http;
pub mod parser;
pub mod settings;

pub use gateway::RequestsDrugCatalog;
pub use http::{
    HttpMethod, HttpRequest, HttpResponse, HttpTransport, ReqwestTransport, RetryEvent,
    RetryObserver,
};
pub use parser::{extract_hidden_fields, parse_details, parse_search_results, DrugEyeHtmlParser};
pub use settings::{DrugEyeConfig, DEFAULT_USER_AGENT};
