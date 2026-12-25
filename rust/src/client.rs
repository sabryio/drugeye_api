//! Backward-compatible convenience facade for the original Rust client.
//!
//! New code can use [`crate::factory::create_client`] and
//! [`crate::application::DrugEyeService`] directly; this facade keeps the
//! `DrugEyeClient` name and method set for existing callers.

use crate::application::DrugEyeService;
use crate::domain::{DrugDetails, DrugRecord, ImageInfo, Result};
use crate::factory::create_client;
use crate::infrastructure::{DrugEyeConfig, RequestsDrugCatalog, RetryObserver};

/// Client for the DrugEye ASP.NET WebForms search application.
pub struct DrugEyeClient {
    service: DrugEyeService<RequestsDrugCatalog>,
}

impl DrugEyeClient {
    /// Build a client from environment variables / `.env` / defaults.
    pub fn new() -> Result<Self> {
        Self::with_config(DrugEyeConfig::from_env())
    }

    /// Build a client with explicit configuration.
    pub fn with_config(config: DrugEyeConfig) -> Result<Self> {
        Ok(Self {
            service: create_client(config)?,
        })
    }

    /// Build a client from the environment that reports HTTP retry progress.
    pub fn new_with_retry_observer(observer: RetryObserver) -> Result<Self> {
        let catalog = crate::factory::create_catalog(DrugEyeConfig::from_env())?
            .with_retry_observer(observer);
        Ok(Self {
            service: DrugEyeService::new(catalog),
        })
    }

    /// Normalized base URL of the search application.
    #[must_use]
    pub fn base_url(&self) -> &str {
        self.service.catalog().base_url()
    }

    /// Effective configuration (with normalized base URL).
    #[must_use]
    pub fn config(&self) -> &DrugEyeConfig {
        self.service.catalog().config()
    }

    /// Borrow the underlying application service.
    #[must_use]
    pub const fn service(&self) -> &DrugEyeService<RequestsDrugCatalog> {
        &self.service
    }

    /// Mutably borrow the underlying application service.
    pub const fn service_mut(&mut self) -> &mut DrugEyeService<RequestsDrugCatalog> {
        &mut self.service
    }

    /// Consume the facade and return the application service.
    #[must_use]
    pub fn into_service(self) -> DrugEyeService<RequestsDrugCatalog> {
        self.service
    }

    /// Search for drugs by name using one of the form submit buttons.
    pub async fn search(&mut self, term: &str, button: &str) -> Result<Vec<DrugRecord>> {
        self.service.search(term, button).await
    }

    /// Fetch the "more" details page (`apiforus/gi.aspx?passed=<name>`).
    pub async fn get_details(&mut self, drug_name: &str) -> Result<DrugDetails> {
        self.service.get_details(drug_name).await
    }

    /// Fetch details using a result's `more_title`, falling back to its name.
    pub async fn get_details_for_record(&mut self, record: &DrugRecord) -> Result<DrugDetails> {
        self.service.get_details_for_record(record).await
    }

    /// Drugs sharing the same generic group (`?gname=<code>geno`).
    pub async fn get_similars(&mut self, gname: &str) -> Result<Vec<DrugRecord>> {
        self.service.get_similars(gname).await
    }

    /// Alternative drugs for a gname (`?gname=<code>alto`).
    pub async fn get_alternatives(&mut self, gname: &str) -> Result<Vec<DrugRecord>> {
        self.service.get_alternatives(gname).await
    }

    /// Fetch a `gname` page (`kind` is `"geno"` or `"alto"`) with an explicit
    /// number of fresh-session attempts.
    pub async fn fetch_gname_page(
        &mut self,
        gname: &str,
        kind: &str,
        attempts: usize,
    ) -> Result<Vec<DrugRecord>> {
        self.service.fetch_gname_page(gname, kind, attempts).await
    }

    /// Image URLs for a numeric `gname`, optionally checking the `.jpg` with HEAD.
    pub async fn get_image_info(&mut self, gname: &str, check_exists: bool) -> Result<ImageInfo> {
        self.service.get_image_info(gname, check_exists).await
    }
}
