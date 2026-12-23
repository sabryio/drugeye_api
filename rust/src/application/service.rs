//! Application use cases for the DrugEye client.
//!
//! The service validates raw inputs into domain value objects and delegates
//! I/O to an injected [`DrugCatalog`] port.

use crate::application::ports::DrugCatalog;
use crate::application::queries::SearchQuery;
use crate::domain::{DrugDetails, DrugName, DrugRecord, Gname, GnameKind, ImageInfo, Result};

/// Use-case facade over a [`DrugCatalog`].
pub struct DrugEyeService<C: DrugCatalog> {
    catalog: C,
}

impl<C: DrugCatalog> DrugEyeService<C> {
    /// Wrap a catalog adapter (the HTTP gateway in production, a fake in tests).
    pub const fn new(catalog: C) -> Self {
        Self { catalog }
    }

    /// Borrow the underlying catalog adapter.
    #[must_use]
    pub const fn catalog(&self) -> &C {
        &self.catalog
    }

    /// Mutably borrow the underlying catalog adapter.
    pub const fn catalog_mut(&mut self) -> &mut C {
        &mut self.catalog
    }

    /// Consume the service and return the catalog adapter.
    #[must_use]
    pub fn into_catalog(self) -> C {
        self.catalog
    }

    /// Search for drugs by name.
    ///
    /// `button` is one of `search` (the site's default), `ex`, `g`, `p`, `ph`,
    /// or `help`; English names return real matches and Arabic terms round-trip
    /// as UTF-8 but are not matched by the site.
    pub async fn search(&mut self, term: &str, button: &str) -> Result<Vec<DrugRecord>> {
        let query = SearchQuery::parse(term, button)?;
        self.catalog.search(&query).await
    }

    /// Fetch the "more" details page for a raw drug name.
    pub async fn get_details(&mut self, drug_name: &str) -> Result<DrugDetails> {
        let name = DrugName::parse(drug_name)?;
        self.catalog.get_details(&name).await
    }

    /// Fetch details using a record's `more_title`, falling back to its name.
    pub async fn get_details_for_record(&mut self, record: &DrugRecord) -> Result<DrugDetails> {
        self.catalog.get_details(record.details_key()).await
    }

    /// Fetch drugs sharing the same generic/group (`geno` page).
    pub async fn get_similars(&mut self, gname: &str) -> Result<Vec<DrugRecord>> {
        let code = Gname::parse(gname)?;
        self.catalog.get_similars(&code).await
    }

    /// Fetch alternative drugs (`alto` page).
    pub async fn get_alternatives(&mut self, gname: &str) -> Result<Vec<DrugRecord>> {
        let code = Gname::parse(gname)?;
        self.catalog.get_alternatives(&code).await
    }

    /// Fetch an arbitrary `gname` page (`kind` is `"geno"` or `"alto"`) with
    /// a caller-chosen number of fresh-session attempts.
    pub async fn fetch_gname_page(
        &mut self,
        gname: &str,
        kind: &str,
        attempts: usize,
    ) -> Result<Vec<DrugRecord>> {
        let code = Gname::parse(gname)?;
        let kind = GnameKind::parse(kind)?;
        self.catalog.fetch_gname_page(&code, kind, attempts).await
    }

    /// Return custom image URLs for a numeric `gname` and optionally HEAD the image.
    pub async fn get_image_info(&mut self, gname: &str, check_exists: bool) -> Result<ImageInfo> {
        let code = Gname::parse(gname)?;
        self.catalog.get_image_info(&code, check_exists).await
    }
}
