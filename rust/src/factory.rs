//! Composition root: wire settings, transport, parser, gateway, and service.

use crate::application::DrugEyeService;
use crate::domain::Result;
use crate::infrastructure::{DrugEyeConfig, RequestsDrugCatalog};

/// Build the HTTP catalog adapter from explicit configuration.
pub fn create_catalog(config: DrugEyeConfig) -> Result<RequestsDrugCatalog> {
    RequestsDrugCatalog::new(config)
}

/// Build the HTTP catalog adapter from `DRUGEYE_*` environment / `.env`.
pub fn create_catalog_from_env() -> Result<RequestsDrugCatalog> {
    create_catalog(DrugEyeConfig::from_env())
}

/// Build a ready-to-use [`DrugEyeService`] wired to the live site.
pub fn create_client(config: DrugEyeConfig) -> Result<DrugEyeService<RequestsDrugCatalog>> {
    Ok(DrugEyeService::new(create_catalog(config)?))
}

/// Build a [`DrugEyeService`] configured from environment / `.env`.
pub fn create_client_from_env() -> Result<DrugEyeService<RequestsDrugCatalog>> {
    create_client(DrugEyeConfig::from_env())
}
