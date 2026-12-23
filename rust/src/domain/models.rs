//! Rich domain models for the DrugEye client.
//!
//! Value objects ([`Gname`], [`DrugName`], [`SearchButton`], [`GnameKind`])
//! enforce the site's input invariants, and the record types expose behaviour
//! (price extraction, detail lookup keys, link building) rather than being
//! passive data bags.

use std::fmt;
use std::str::FromStr;

use crate::domain::errors::{DrugEyeError, Result};
use crate::domain::urls;

/// Submit buttons exposed by the ASP.NET search form.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SearchButton {
    /// Default search button (`b1=search`).
    Search,
    /// `BtnSearchEx=Ex`.
    Ex,
    /// Generic-name search (`BG=G`), observed to return up to 100 records.
    G,
    /// `BP=P`.
    P,
    /// `Button1=PH`.
    Ph,
    /// `BtnHelp=H`.
    Help,
}

impl SearchButton {
    /// Every known search button, in documentation order.
    pub const ALL: [Self; 6] = [
        Self::Search,
        Self::Ex,
        Self::G,
        Self::P,
        Self::Ph,
        Self::Help,
    ];

    /// Button name accepted by the public API (for example `"search"`).
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Search => "search",
            Self::Ex => "ex",
            Self::G => "g",
            Self::P => "p",
            Self::Ph => "ph",
            Self::Help => "help",
        }
    }

    /// Form field name and value posted when this button is submitted.
    #[must_use]
    pub const fn posted_field(self) -> (&'static str, &'static str) {
        match self {
            Self::Search => ("b1", "search"),
            Self::Ex => ("BtnSearchEx", "Ex"),
            Self::G => ("BG", "G"),
            Self::P => ("BP", "P"),
            Self::Ph => ("Button1", "PH"),
            Self::Help => ("BtnHelp", "H"),
        }
    }

    /// Parse a button name case-insensitively, trimming surrounding whitespace.
    pub fn parse(raw: &str) -> Result<Self> {
        let key = raw.trim().to_ascii_lowercase();
        Self::ALL
            .into_iter()
            .find(|button| button.as_str() == key)
            .ok_or_else(|| {
                let names: Vec<&str> = Self::ALL.iter().map(|button| button.as_str()).collect();
                DrugEyeError::invalid_input(format!(
                    "unknown button {raw:?}; choose from: {}",
                    names.join(", ")
                ))
            })
    }
}

impl fmt::Display for SearchButton {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for SearchButton {
    type Err = DrugEyeError;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

/// Which `?gname=<code><kind>` page to fetch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GnameKind {
    /// Similar drugs (`geno`).
    Geno,
    /// Alternative drugs (`alto`).
    Alto,
}

impl GnameKind {
    /// Query suffix posted after the numeric `gname` code.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Geno => "geno",
            Self::Alto => "alto",
        }
    }

    /// Parse `"geno"` or `"alto"` case-insensitively.
    pub fn parse(raw: &str) -> Result<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "geno" => Ok(Self::Geno),
            "alto" => Ok(Self::Alto),
            _ => Err(DrugEyeError::invalid_input("kind must be 'geno' or 'alto'")),
        }
    }
}

impl fmt::Display for GnameKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for GnameKind {
    type Err = DrugEyeError;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

/// Validated numeric drug code used by `geno`, `alto`, image, and details links.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Gname(String);

impl Gname {
    /// Validate and trim a numeric `gname` code (ASCII digits only).
    pub fn parse(raw: &str) -> Result<Self> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(DrugEyeError::invalid_input("gname must not be empty"));
        }
        if !trimmed.bytes().all(|byte| byte.is_ascii_digit()) {
            return Err(DrugEyeError::invalid_input(format!(
                "gname must be numeric, got {raw:?}"
            )));
        }
        Ok(Self(trimmed.to_string()))
    }

    /// The validated numeric code.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Custom image id: `gname * gname * 18 + 12131415`.
    pub fn image_name(&self) -> Result<String> {
        let number: u128 = self.0.parse().map_err(|_| {
            DrugEyeError::invalid_input(format!("gname is too large: {:?}", self.0))
        })?;
        number
            .checked_mul(number)
            .and_then(|square| square.checked_mul(18))
            .and_then(|scaled| scaled.checked_add(12_131_415))
            .map(|value| value.to_string())
            .ok_or_else(|| DrugEyeError::invalid_input(format!("gname is too large: {:?}", self.0)))
    }

    /// Direct custom-image URL on the site origin.
    pub fn image_url(&self, base_url: &str) -> Result<String> {
        urls::image_url_for(self, base_url)
    }

    /// URL of the page that renders this drug's custom image.
    pub fn show_image_url(&self, base_url: &str) -> Result<String> {
        let image_name = self.image_name()?;
        urls::show_image_url(base_url, &image_name)
    }

    /// URL of the `geno` (similar drugs) page.
    pub fn similars_url(&self, base_url: &str) -> Result<String> {
        urls::gname_page_url(base_url, self, GnameKind::Geno)
    }

    /// URL of the `alto` (alternative drugs) page.
    pub fn alternatives_url(&self, base_url: &str) -> Result<String> {
        urls::gname_page_url(base_url, self, GnameKind::Alto)
    }
}

impl fmt::Display for Gname {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl FromStr for Gname {
    type Err = DrugEyeError;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

/// Validated non-empty drug name used for details lookups and record names.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct DrugName(String);

impl DrugName {
    /// Trim surrounding whitespace and require a non-empty name.
    pub fn parse(raw: &str) -> Result<Self> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(DrugEyeError::invalid_input("drug_name must not be empty"));
        }
        Ok(Self(trimmed.to_string()))
    }

    /// The trimmed drug name.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for DrugName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl FromStr for DrugName {
    type Err = DrugEyeError;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

impl AsRef<str> for DrugName {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

/// A single drug row from a search, similars, or alternatives table.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DrugRecord {
    name: DrugName,
    price: Option<String>,
    generic: Option<String>,
    category: Option<String>,
    manufacturer: Option<String>,
    gname: Option<Gname>,
    more_title: Option<DrugName>,
    image_hint: Option<String>,
    more_url: Option<String>,
    similars_url: Option<String>,
    alternatives_url: Option<String>,
    image_url: Option<String>,
    show_image_url: Option<String>,
}

impl DrugRecord {
    /// Create a record with its required non-empty name and optional price.
    #[must_use]
    pub fn new(name: DrugName, price: Option<String>) -> Self {
        Self {
            name,
            price: price.filter(|value| !value.trim().is_empty()),
            generic: None,
            category: None,
            manufacturer: None,
            gname: None,
            more_title: None,
            image_hint: None,
            more_url: None,
            similars_url: None,
            alternatives_url: None,
            image_url: None,
            show_image_url: None,
        }
    }

    /// Attach the descriptive rows (generic, category, manufacturer).
    #[must_use]
    pub fn with_details(
        mut self,
        generic: Option<String>,
        category: Option<String>,
        manufacturer: Option<String>,
    ) -> Self {
        self.generic = generic;
        self.category = category;
        self.manufacturer = manufacturer;
        self
    }

    /// Attach the nested options row (gname, "more" title, image hint).
    #[must_use]
    pub fn with_options(
        mut self,
        gname: Option<Gname>,
        more_title: Option<DrugName>,
        image_hint: Option<String>,
    ) -> Self {
        self.gname = gname;
        self.more_title = more_title;
        self.image_hint = image_hint;
        self
    }

    /// Populate the derived links (`more`, similars, alternatives, image).
    ///
    /// Links that cannot be built (for example because of an invalid base URL)
    /// are left as `None`, matching the parser's best-effort behaviour.
    pub fn attach_links(&mut self, base_url: &str) {
        if let Some(title) = self.more_title.as_ref() {
            if let Ok(url) = urls::details_url(base_url, title) {
                self.more_url = Some(url);
            }
        }
        if let Some(gname) = self.gname.as_ref() {
            if let Ok(url) = gname.similars_url(base_url) {
                self.similars_url = Some(url);
            }
            if let Ok(url) = gname.alternatives_url(base_url) {
                self.alternatives_url = Some(url);
            }
            if let Ok(url) = gname.image_url(base_url) {
                self.image_url = Some(url);
                if let Ok(show_url) = gname.show_image_url(base_url) {
                    self.show_image_url = Some(show_url);
                }
            }
        }
    }

    /// Drug name shown in the results table.
    #[must_use]
    pub fn name(&self) -> &str {
        self.name.as_str()
    }

    /// Raw price string (for example `"27"` or `"1.5"`).
    #[must_use]
    pub fn price(&self) -> Option<&str> {
        self.price.as_deref()
    }

    /// Numeric part of the price (for example `"27L.E"` -> `27.0`).
    #[must_use]
    pub fn price_number(&self) -> Option<f64> {
        parse_price_number(self.price.as_deref()?)
    }

    /// Generic / active ingredient.
    #[must_use]
    pub fn generic(&self) -> Option<&str> {
        self.generic.as_deref()
    }

    /// Therapeutic category (for example `"antipyretic"`).
    #[must_use]
    pub fn category(&self) -> Option<&str> {
        self.category.as_deref()
    }

    /// Manufacturer name.
    #[must_use]
    pub fn manufacturer(&self) -> Option<&str> {
        self.manufacturer.as_deref()
    }

    /// Numeric code used by the `geno` / `alto` / image endpoints.
    #[must_use]
    pub fn gname(&self) -> Option<&Gname> {
        self.gname.as_ref()
    }

    /// Title used for the "more" details link, when present.
    #[must_use]
    pub fn more_title(&self) -> Option<&str> {
        self.more_title.as_ref().map(DrugName::as_str)
    }

    /// Short hint used by the page's image search.
    #[must_use]
    pub fn image_hint(&self) -> Option<&str> {
        self.image_hint.as_deref()
    }

    /// Details-page URL derived from the "more" title.
    #[must_use]
    pub fn more_url(&self) -> Option<&str> {
        self.more_url.as_deref()
    }

    /// Similars page URL derived from `gname`.
    #[must_use]
    pub fn similars_url(&self) -> Option<&str> {
        self.similars_url.as_deref()
    }

    /// Alternatives page URL derived from `gname`.
    #[must_use]
    pub fn alternatives_url(&self) -> Option<&str> {
        self.alternatives_url.as_deref()
    }

    /// Direct custom-image URL derived from `gname`.
    #[must_use]
    pub fn image_url(&self) -> Option<&str> {
        self.image_url.as_deref()
    }

    /// Show-image page URL derived from `gname`.
    #[must_use]
    pub fn show_image_url(&self) -> Option<&str> {
        self.show_image_url.as_deref()
    }

    /// Key passed to `gi.aspx?passed=`: `more_title` when present, else name.
    #[must_use]
    pub fn details_key(&self) -> &DrugName {
        self.more_title.as_ref().unwrap_or(&self.name)
    }
}

/// Fields from the `apiforus/gi.aspx?passed=<drug name>` details page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DrugDetails {
    name: Option<DrugName>,
    price: Option<String>,
    description: Option<String>,
    category: Option<String>,
    source_url: String,
    raw_html_length: usize,
}

impl DrugDetails {
    /// Create details from the parsed fields.
    #[must_use]
    pub fn new(
        name: Option<DrugName>,
        price: Option<String>,
        description: Option<String>,
        category: Option<String>,
        source_url: impl Into<String>,
        raw_html_length: usize,
    ) -> Self {
        Self {
            name,
            price,
            description,
            category,
            source_url: source_url.into(),
            raw_html_length,
        }
    }

    /// Drug name, if the page contained one.
    #[must_use]
    pub fn name(&self) -> Option<&str> {
        self.name.as_ref().map(DrugName::as_str)
    }

    /// Raw price string, if present.
    #[must_use]
    pub fn price(&self) -> Option<&str> {
        self.price.as_deref()
    }

    /// Numeric part of the price, if present.
    #[must_use]
    pub fn price_number(&self) -> Option<f64> {
        parse_price_number(self.price.as_deref()?)
    }

    /// Long description text, if present.
    #[must_use]
    pub fn description(&self) -> Option<&str> {
        self.description.as_deref()
    }

    /// Green category row, if present.
    #[must_use]
    pub fn category(&self) -> Option<&str> {
        self.category.as_deref()
    }

    /// Final URL the details page was fetched from.
    #[must_use]
    pub fn source_url(&self) -> &str {
        &self.source_url
    }

    /// Length in bytes of the HTML that was parsed.
    #[must_use]
    pub const fn raw_html_length(&self) -> usize {
        self.raw_html_length
    }

    /// Whether the page contained no drug data (for example an unknown name).
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.name.is_none()
            && self.price.is_none()
            && self.description.is_none()
            && self.category.is_none()
    }
}

/// Custom image URLs for a numeric `gname` and optional existence result.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageInfo {
    gname: Gname,
    image_name: String,
    image_url: String,
    show_image_url: String,
    rendered_src: Option<String>,
    exists: Option<bool>,
}

impl ImageInfo {
    /// Build image URLs for a validated `gname` and normalized base URL.
    pub fn new(gname: &Gname, base_url: &str) -> Result<Self> {
        let image_name = gname.image_name()?;
        let image_url = gname.image_url(base_url)?;
        let show_image_url = urls::show_image_url(base_url, &image_name)?;
        Ok(Self {
            gname: gname.clone(),
            image_name,
            image_url,
            show_image_url,
            rendered_src: None,
            exists: None,
        })
    }

    /// Record the `<img src>` found on the show-image page.
    #[must_use]
    pub fn with_rendered_src(mut self, rendered_src: Option<String>) -> Self {
        self.rendered_src = rendered_src;
        self
    }

    /// Record the result of the optional `HEAD` existence check.
    #[must_use]
    pub fn with_exists(mut self, exists: bool) -> Self {
        self.exists = Some(exists);
        self
    }

    /// Numeric drug code the image belongs to.
    #[must_use]
    pub fn gname(&self) -> &Gname {
        &self.gname
    }

    /// Computed custom image id.
    #[must_use]
    pub fn image_name(&self) -> &str {
        &self.image_name
    }

    /// Direct custom-image URL.
    #[must_use]
    pub fn image_url(&self) -> &str {
        &self.image_url
    }

    /// Show-image page URL.
    #[must_use]
    pub fn show_image_url(&self) -> &str {
        &self.show_image_url
    }

    /// Absolute `<img src>` rendered by the show-image page, if any.
    #[must_use]
    pub fn rendered_src(&self) -> Option<&str> {
        self.rendered_src.as_deref()
    }

    /// Result of the optional `HEAD` check (`None` when not requested).
    #[must_use]
    pub const fn exists(&self) -> Option<bool> {
        self.exists
    }
}

/// Extract the leading numeric part of a price string.
#[must_use]
pub fn parse_price_number(text: &str) -> Option<f64> {
    let start = text.find(|ch: char| ch.is_ascii_digit())?;
    let rest = &text[start..];
    let end = rest
        .find(|ch: char| !(ch.is_ascii_digit() || ch == '.'))
        .unwrap_or(rest.len());
    rest[..end].parse::<f64>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_price_numbers() {
        assert_eq!(parse_price_number("27L.E"), Some(27.0));
        assert_eq!(parse_price_number("1.5"), Some(1.5));
        assert_eq!(parse_price_number("N/A"), None);
    }

    #[test]
    fn validates_gname_and_computes_image_ids() {
        let gname = Gname::parse(" 6307 ").unwrap();
        assert_eq!(gname.as_str(), "6307");
        assert_eq!(gname.image_name().unwrap(), "728139897");
        assert_eq!(
            gname.image_url("http://example.test/app").unwrap(),
            "http://example.test/drugeye_custom_images/728139897.jpg"
        );
        for bad in ["", "   ", "abc", "-1", "12.5", "٦٣٠٧"] {
            assert!(matches!(
                Gname::parse(bad),
                Err(DrugEyeError::InvalidInput(_))
            ));
        }
        assert!(Gname::parse("9".repeat(40).as_str())
            .and_then(|value| value.image_name())
            .is_err());
    }

    #[test]
    fn parses_buttons_and_kinds_case_insensitively() {
        assert_eq!(SearchButton::parse(" G ").unwrap(), SearchButton::G);
        assert_eq!(SearchButton::G.posted_field(), ("BG", "G"));
        assert_eq!(SearchButton::Help.to_string(), "help");
        let error = SearchButton::parse("nope").unwrap_err();
        assert!(error.to_string().contains("search"));
        assert_eq!(GnameKind::parse("ALTO").unwrap(), GnameKind::Alto);
        assert!(GnameKind::parse("bogus").is_err());
    }

    #[test]
    fn validates_drug_names() {
        assert_eq!(DrugName::parse("  ABC  ").unwrap().as_str(), "ABC");
        assert!(DrugName::parse("   ").is_err());
    }

    #[test]
    fn records_expose_behaviour_and_links() {
        let gname = Gname::parse("42").unwrap();
        let mut record =
            DrugRecord::new(DrugName::parse("TEST DRUG").unwrap(), Some("27L.E".into()))
                .with_details(Some("GENERIC".into()), Some("analgesic".into()), None)
                .with_options(
                    Some(gname),
                    Some(DrugName::parse("MORE TITLE").unwrap()),
                    Some("HINT".into()),
                );
        record.attach_links("http://example.test/app/");

        assert_eq!(record.name(), "TEST DRUG");
        assert_eq!(record.price_number(), Some(27.0));
        assert_eq!(record.generic(), Some("GENERIC"));
        assert_eq!(record.details_key().as_str(), "MORE TITLE");
        assert_eq!(
            record.more_url(),
            Some("http://example.test/app/apiforus/gi.aspx?passed=MORE+TITLE")
        );
        assert_eq!(
            record.similars_url(),
            Some("http://example.test/app/drugeye-android-live-go.aspx?gname=42geno")
        );
        assert_eq!(
            record.alternatives_url(),
            Some("http://example.test/app/drugeye-android-live-go.aspx?gname=42alto")
        );
        assert_eq!(
            record.image_url(),
            Some("http://example.test/drugeye_custom_images/12163167.jpg")
        );
        assert_eq!(
            record.show_image_url(),
            Some("http://example.test/app/drugeye-show-image.aspx?gname=12163167")
        );

        let plain = DrugRecord::new(DrugName::parse("PLAIN").unwrap(), Some("  ".into()));
        assert_eq!(plain.price(), None);
        assert_eq!(plain.details_key().as_str(), "PLAIN");
        assert_eq!(plain.more_url(), None);
    }

    #[test]
    fn details_and_image_info_expose_behaviour() {
        let empty = DrugDetails::new(None, None, None, None, "http://example.test/gi.aspx", 0);
        assert!(empty.is_empty());
        assert_eq!(empty.price_number(), None);

        let full = DrugDetails::new(
            Some(DrugName::parse("PARACETAGEN").unwrap()),
            Some("27L.E".into()),
            Some("About Paracetamol".into()),
            Some("antipyretic".into()),
            "http://example.test/gi.aspx",
            123,
        );
        assert!(!full.is_empty());
        assert_eq!(full.price_number(), Some(27.0));
        assert_eq!(full.raw_html_length(), 123);

        let info = ImageInfo::new(&Gname::parse("42").unwrap(), "http://example.test/app")
            .unwrap()
            .with_rendered_src(Some("http://example.test/x.jpg".into()))
            .with_exists(true);
        assert_eq!(info.gname().as_str(), "42");
        assert_eq!(info.image_name(), "12163167");
        assert_eq!(
            info.image_url(),
            "http://example.test/drugeye_custom_images/12163167.jpg"
        );
        assert_eq!(info.rendered_src(), Some("http://example.test/x.jpg"));
        assert_eq!(info.exists(), Some(true));
    }
}
