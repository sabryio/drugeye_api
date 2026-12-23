//! Output ports (interfaces) that infrastructure adapters implement.

use crate::application::queries::SearchQuery;
use crate::domain::{DrugDetails, DrugName, DrugRecord, Gname, GnameKind, ImageInfo, Result};

/// Remote drug catalog used by the application layer.
///
/// Implementations live in the infrastructure layer and translate these
/// domain-typed calls into HTTP requests and HTML parsing. The trait uses
/// native async methods and is consumed generically by
/// [`crate::application::DrugEyeService`].
#[allow(async_fn_in_trait)]
pub trait DrugCatalog {
    /// Search for drugs by name using a submit button.
    async fn search(&mut self, query: &SearchQuery) -> Result<Vec<DrugRecord>>;

    /// Fetch the "more" details page for a validated drug name.
    async fn get_details(&mut self, drug_name: &DrugName) -> Result<DrugDetails>;

    /// Fetch drugs sharing the same generic/group (`geno` page).
    async fn get_similars(&mut self, gname: &Gname) -> Result<Vec<DrugRecord>>;

    /// Fetch alternative drugs (`alto` page).
    async fn get_alternatives(&mut self, gname: &Gname) -> Result<Vec<DrugRecord>>;

    /// Fetch an arbitrary `geno` / `alto` page with a caller-chosen number of
    /// fresh-session attempts.
    async fn fetch_gname_page(
        &mut self,
        gname: &Gname,
        kind: GnameKind,
        attempts: usize,
    ) -> Result<Vec<DrugRecord>>;

    /// Return custom image URLs and optionally check whether the image exists.
    async fn get_image_info(&mut self, gname: &Gname, check_exists: bool) -> Result<ImageInfo>;
}
