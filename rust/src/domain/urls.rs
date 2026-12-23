//! Pure URL and image-id helpers derived from the site's JavaScript.
//!
//! This module contains protocol knowledge only: no network, parsing, or
//! logging.

use url::Url;

use crate::domain::errors::{DrugEyeError, Result};
use crate::domain::models::{DrugName, Gname, GnameKind};

/// Default base URL of the DrugEye Android search application.
pub const DEFAULT_BASE_URL: &str = "http://www.drugeye.pharorg.com/drugeyeapp/android-search";
/// ASP.NET search page under the base URL.
pub const SEARCH_PAGE: &str = "drugeye-android-live-go.aspx";
/// "More" details page under the base URL.
pub const DETAILS_PAGE: &str = "apiforus/gi.aspx";
/// Custom-image show page under the base URL.
pub const SHOW_IMAGE_PAGE: &str = "drugeye-show-image.aspx";
/// Directory containing custom drug images on the site origin.
pub const CUSTOM_IMAGES_DIR: &str = "drugeye_custom_images";

/// Trim whitespace and trailing slashes from a base URL.
pub fn normalize_base_url(base_url: &str) -> Result<String> {
    let normalized = base_url.trim().trim_end_matches('/');
    if normalized.is_empty() {
        return Err(DrugEyeError::invalid_input("base_url must not be empty"));
    }
    Ok(normalized.to_string())
}

/// Return `scheme://authority` for a base URL (used for the `Origin` header
/// and image URLs).
pub fn origin_of(base_url: &str) -> Result<String> {
    let normalized = normalize_base_url(base_url)?;
    let parsed = parse_url(&normalized)?;
    let authority = parsed.authority();
    if parsed.scheme().is_empty() || authority.is_empty() {
        return Err(DrugEyeError::invalid_url(
            base_url,
            "expected an absolute URL with scheme and host",
        ));
    }
    Ok(format!("{}://{}", parsed.scheme(), authority))
}

/// URL of the ASP.NET search page.
pub fn search_page_url(base_url: &str) -> Result<String> {
    Ok(build_url(base_url, SEARCH_PAGE)?.to_string())
}

/// URL of the "more" details page for a validated drug name.
pub fn details_url(base_url: &str, drug_name: &DrugName) -> Result<String> {
    url_with_query(base_url, DETAILS_PAGE, &[("passed", drug_name.as_str())])
}

/// URL of a `?gname=<code>geno|alto` page (similars / alternatives).
pub fn gname_page_url(base_url: &str, gname: &Gname, kind: GnameKind) -> Result<String> {
    let value = format!("{}{}", gname.as_str(), kind.as_str());
    url_with_query(base_url, SEARCH_PAGE, &[("gname", &value)])
}

/// URL of the page that renders a drug's custom image.
pub fn show_image_url(base_url: &str, image_name: &str) -> Result<String> {
    url_with_query(base_url, SHOW_IMAGE_PAGE, &[("gname", image_name)])
}

/// Direct custom-image URL: `<origin>/drugeye_custom_images/<id>.jpg`.
pub fn image_url_for(gname: &Gname, base_url: &str) -> Result<String> {
    let image_name = gname.image_name()?;
    let origin = origin_of(base_url)?;
    Ok(format!("{origin}/{CUSTOM_IMAGES_DIR}/{image_name}.jpg"))
}

/// Compute the custom image id used by the page's JavaScript:
/// `image_id = gname * gname * 18 + 12131415`.
pub fn compute_image_name(gname: &str) -> Result<String> {
    Gname::parse(gname)?.image_name()
}

/// Parse a raw `gname` and build its direct custom-image URL.
pub fn build_image_url(gname: &str, base_url: &str) -> Result<String> {
    let gname = Gname::parse(gname)?;
    image_url_for(&gname, base_url)
}

fn parse_url(raw: &str) -> Result<Url> {
    Url::parse(raw).map_err(|error| DrugEyeError::invalid_url(raw, error.to_string()))
}

fn build_url(base_url: &str, path: &str) -> Result<Url> {
    let normalized = normalize_base_url(base_url)?;
    let raw = format!("{normalized}/{path}");
    parse_url(&raw)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_base_url() {
        assert_eq!(
            normalize_base_url("  http://example.test/app///  ").unwrap(),
            "http://example.test/app"
        );
        assert!(matches!(
            normalize_base_url("   "),
            Err(DrugEyeError::InvalidInput(_))
        ));
    }

    #[test]
    fn extracts_origin() {
        assert_eq!(
            origin_of("http://example.test:8080/app/path/").unwrap(),
            "http://example.test:8080"
        );
        assert!(matches!(
            origin_of("not a url"),
            Err(DrugEyeError::InvalidUrl { .. })
        ));
    }

    #[test]
    fn builds_page_urls_with_plus_query_encoding() {
        let base = "http://example.test/app/";
        let name = DrugName::parse("PARACETAGEN 1 GM/100ML").unwrap();
        assert_eq!(
            search_page_url(base).unwrap(),
            "http://example.test/app/drugeye-android-live-go.aspx"
        );
        assert_eq!(
            details_url(base, &name).unwrap(),
            "http://example.test/app/apiforus/gi.aspx?passed=PARACETAGEN+1+GM%2F100ML"
        );
        let gname = Gname::parse(" 6307 ").unwrap();
        assert_eq!(
            gname_page_url(base, &gname, GnameKind::Geno).unwrap(),
            "http://example.test/app/drugeye-android-live-go.aspx?gname=6307geno"
        );
        assert_eq!(
            gname_page_url(base, &gname, GnameKind::Alto).unwrap(),
            "http://example.test/app/drugeye-android-live-go.aspx?gname=6307alto"
        );
        assert_eq!(
            show_image_url(base, "728139897").unwrap(),
            "http://example.test/app/drugeye-show-image.aspx?gname=728139897"
        );
    }

    #[test]
    fn builds_image_url_from_origin() {
        assert_eq!(compute_image_name("6307").unwrap(), "728139897");
        assert_eq!(
            build_image_url("6307", DEFAULT_BASE_URL).unwrap(),
            "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
        );
        assert!(build_image_url("6307", "not a url").is_err());
    }
}
