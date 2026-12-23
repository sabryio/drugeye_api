//! Application layer: use cases, input validation, and output ports.

pub mod ports;
pub mod queries;
pub mod service;

pub use ports::DrugCatalog;
pub use queries::SearchQuery;
pub use service::DrugEyeService;
