//! Domain layer: errors, rich value objects/models, and pure URL helpers.
//!
//! This layer has no network, parsing, or environment access.

pub mod errors;
pub mod models;
pub mod urls;

pub use errors::{DrugEyeError, Result};
pub use models::{
    parse_price_number, DrugDetails, DrugName, DrugRecord, Gname, GnameKind, ImageInfo,
    SearchButton,
};
pub use urls::{
    build_image_url, compute_image_name, details_url, gname_page_url, image_url_for,
    normalize_base_url, origin_of, search_page_url, show_image_url, CUSTOM_IMAGES_DIR,
    DEFAULT_BASE_URL, DETAILS_PAGE, SEARCH_PAGE, SHOW_IMAGE_PAGE,
};
