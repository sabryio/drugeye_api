//! Serializable DTOs crossing the Tauri IPC boundary.
//!
//! The core `drugeye-api` crate keeps its rich domain models free of serde
//! concerns; this adapter maps them into plain records for the TypeScript
//! contract. Optional fields are omitted from JSON when they are `None`.

use drugeye_api::{DrugDetails, DrugRecord, ImageInfo};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
pub struct DrugRecordDto {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub price: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub price_number: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub generic: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manufacturer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gname: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_hint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub similars_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alternatives_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_image_url: Option<String>,
}

impl From<&DrugRecord> for DrugRecordDto {
    fn from(record: &DrugRecord) -> Self {
        Self {
            name: record.name().to_string(),
            price: record.price().map(str::to_string),
            price_number: record.price_number(),
            generic: record.generic().map(str::to_string),
            category: record.category().map(str::to_string),
            manufacturer: record.manufacturer().map(str::to_string),
            gname: record.gname().map(|gname| gname.as_str().to_string()),
            more_title: record.more_title().map(str::to_string),
            image_hint: record.image_hint().map(str::to_string),
            more_url: record.more_url().map(str::to_string),
            similars_url: record.similars_url().map(str::to_string),
            alternatives_url: record.alternatives_url().map(str::to_string),
            image_url: record.image_url().map(str::to_string),
            show_image_url: record.show_image_url().map(str::to_string),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DrugDetailsDto {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub price: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub price_number: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub source_url: String,
    pub raw_html_length: usize,
    pub is_empty: bool,
}

impl From<&DrugDetails> for DrugDetailsDto {
    fn from(details: &DrugDetails) -> Self {
        Self {
            name: details.name().map(str::to_string),
            price: details.price().map(str::to_string),
            price_number: details.price_number(),
            description: details.description().map(str::to_string),
            category: details.category().map(str::to_string),
            source_url: details.source_url().to_string(),
            raw_html_length: details.raw_html_length(),
            is_empty: details.is_empty(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ImageInfoDto {
    pub gname: String,
    pub image_name: String,
    pub image_url: String,
    pub show_image_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rendered_src: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exists: Option<bool>,
}

impl From<&ImageInfo> for ImageInfoDto {
    fn from(info: &ImageInfo) -> Self {
        Self {
            gname: info.gname().as_str().to_string(),
            image_name: info.image_name().to_string(),
            image_url: info.image_url().to_string(),
            show_image_url: info.show_image_url().to_string(),
            rendered_src: info.rendered_src().map(str::to_string),
            exists: info.exists(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchInput {
    pub term: String,
    pub button: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DetailsInput {
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GnameInput {
    pub gname: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ImageInfoInput {
    pub gname: String,
    pub check_exists: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SearchOutput {
    pub term: String,
    pub button: String,
    pub records: Vec<DrugRecordDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GnameListOutput {
    pub gname: String,
    pub kind: String,
    pub records: Vec<DrugRecordDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RuntimeInfoDto {
    pub base_url: String,
    pub timeout_ms: u64,
    pub max_attempts: u32,
    pub verify_tls: bool,
    pub user_agent: String,
    pub retry_backoff_ms: u64,
}
