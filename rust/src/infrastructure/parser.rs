//! BeautifulSoup-style parser for the DrugEye ASP.NET pages (scraper crate).

use std::collections::HashMap;

use scraper::{ElementRef, Html, Selector};
use url::Url;

use crate::domain::{DrugDetails, DrugName, DrugRecord, Gname};

/// Stateless parser turning DrugEye pages into rich domain models.
#[derive(Debug, Clone, Copy, Default)]
pub struct DrugEyeHtmlParser;

impl DrugEyeHtmlParser {
    /// Return all `<input type="hidden">` name/value pairs from a page.
    #[must_use]
    pub fn parse_hidden_fields(&self, html: &str) -> HashMap<String, String> {
        let doc = Html::parse_document(html);
        let sel = selector("input[type=\"hidden\"]");
        let mut fields = HashMap::new();
        for input in doc.select(&sel) {
            if let Some(name) = input.value().attr("name") {
                let value = input.value().attr("value").unwrap_or("").to_string();
                fields.insert(name.to_string(), value);
            }
        }
        fields
    }

    /// Parse a `<table id="MyTable">` results table into records.
    #[must_use]
    pub fn search_results(&self, html: &str, base_url: &str) -> Vec<DrugRecord> {
        let doc = Html::parse_document(html);
        let table_sel = selector("table#MyTable");
        let Some(table) = doc.select(&table_sel).next() else {
            return Vec::new();
        };

        let opto_sel = selector("table.opto");
        let mut records: Vec<DrugRecord> = Vec::new();
        let mut current: Option<PendingRecord> = None;

        for row in direct_rows(&table) {
            let cells = direct_cells(&row);
            if cells.is_empty() {
                continue;
            }
            if cells.len() >= 2 {
                let name_text = clean_cell(&cells[0]);
                let price_text = clean_cell(&cells[1]);
                if name_text.is_empty() {
                    continue;
                }
                let Ok(name) = DrugName::parse(&name_text) else {
                    continue;
                };
                if let Some(pending) = current.take() {
                    pending.finish(base_url, &mut records);
                }
                current = Some(PendingRecord {
                    name,
                    price: (!price_text.is_empty()).then_some(price_text),
                    details: Vec::new(),
                    gname: None,
                    more_title: None,
                    image_hint: None,
                });
            } else if current.is_some() {
                let cell = &cells[0];
                if cell.select(&opto_sel).next().is_some() {
                    if let Some(pending) = current.as_mut() {
                        attach_options(pending, cell);
                    }
                    if let Some(pending) = current.take() {
                        pending.finish(base_url, &mut records);
                    }
                } else if let Some(pending) = current.as_mut() {
                    let text = clean_cell(cell);
                    if !text.is_empty() {
                        pending.details.push(text);
                    }
                }
            }
        }
        if let Some(pending) = current.take() {
            pending.finish(base_url, &mut records);
        }
        records
    }

    /// Parse the `apiforus/gi.aspx?passed=<name>` details page.
    #[must_use]
    pub fn details(&self, html: &str, source_url: &str) -> DrugDetails {
        let doc = Html::parse_document(html);
        let table_sel = selector("table#MyTable");
        let mut name: Option<DrugName> = None;
        let mut price: Option<String> = None;
        let mut values: Vec<String> = Vec::new();

        if let Some(table) = doc.select(&table_sel).next() {
            for row in direct_rows(&table) {
                let cells = direct_cells(&row);
                if cells.len() >= 2 && name.is_none() && values.is_empty() {
                    let raw_name = clean_cell(&cells[0]);
                    let raw_price = clean_cell(&cells[1]);
                    if let Ok(parsed) = DrugName::parse(&raw_name) {
                        name = Some(parsed);
                    }
                    if !raw_price.is_empty() {
                        price = Some(raw_price);
                    }
                } else if cells.len() == 1 {
                    let text = clean_text(&cells[0]);
                    if !text.is_empty() {
                        values.push(text);
                    }
                }
            }
        }

        let mut category: Option<String> = None;
        if let Some(last) = values.last() {
            if last.chars().count() < 80 && !last.contains('\n') {
                category = values.pop();
            }
        }
        let description = {
            let joined = values
                .iter()
                .filter(|part| !part.trim().is_empty())
                .cloned()
                .collect::<Vec<_>>()
                .join("\n\n");
            let trimmed = joined.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        };

        DrugDetails::new(name, price, description, category, source_url, html.len())
    }

    /// Return the absolute `src` of the first `<img>` on a page.
    #[must_use]
    pub fn image_src(&self, html: &str, page_url: &str) -> Option<String> {
        let doc = Html::parse_document(html);
        let sel = selector("img");
        let image = doc.select(&sel).next()?;
        let src = image.value().attr("src")?.trim();
        if src.is_empty() {
            return None;
        }
        let base = Url::parse(page_url).ok()?;
        base.join(src).ok().map(|url| url.to_string())
    }
}

struct PendingRecord {
    name: DrugName,
    price: Option<String>,
    details: Vec<String>,
    gname: Option<Gname>,
    more_title: Option<DrugName>,
    image_hint: Option<String>,
}

impl PendingRecord {
    fn finish(self, base_url: &str, out: &mut Vec<DrugRecord>) {
        let mut record = DrugRecord::new(self.name, self.price)
            .with_details(
                self.details.first().cloned(),
                self.details.get(1).cloned(),
                self.details.get(2).cloned(),
            )
            .with_options(self.gname, self.more_title, self.image_hint);
        record.attach_links(base_url);
        out.push(record);
    }
}

fn selector(css: &str) -> Selector {
    Selector::parse(css).expect("static CSS selector must be valid")
}

fn collect_text(element: &ElementRef<'_>, out: &mut String) {
    for node in element.descendants() {
        if let Some(text) = node.value().as_text() {
            out.push_str(text);
        } else if let Some(child) = ElementRef::wrap(node) {
            if child.value().name() == "br" {
                out.push('\n');
            }
        }
    }
}

fn raw_text(element: &ElementRef<'_>) -> String {
    let mut out = String::new();
    collect_text(element, &mut out);
    out
}

/// Single-line cell text: all whitespace collapsed and trimmed.
fn clean_cell(element: &ElementRef<'_>) -> String {
    raw_text(element)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Multi-line text: per-line whitespace collapsed, blank lines collapsed.
fn clean_text(element: &ElementRef<'_>) -> String {
    let raw = raw_text(element);
    let mut lines: Vec<String> = Vec::new();
    for line in raw.lines() {
        let collapsed = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.is_empty() && (lines.is_empty() || lines.last().is_some_and(String::is_empty))
        {
            continue;
        }
        lines.push(collapsed);
    }
    while lines.last().is_some_and(String::is_empty) {
        lines.pop();
    }
    lines.join("\n")
}

fn direct_cells<'a>(row: &ElementRef<'a>) -> Vec<ElementRef<'a>> {
    row.children()
        .filter_map(ElementRef::wrap)
        .filter(|child| child.value().name() == "td")
        .collect()
}

fn direct_rows<'a>(table: &ElementRef<'a>) -> Vec<ElementRef<'a>> {
    let row_sel = selector("tr");
    table
        .select(&row_sel)
        .filter(|row| {
            !row.ancestors().any(|ancestor| {
                ElementRef::wrap(ancestor).is_some_and(|element| {
                    element.value().name() == "table"
                        && element.value().classes().any(|class| class == "opto")
                })
            })
        })
        .collect()
}

fn title_of(scope: &ElementRef<'_>, css: &str) -> Option<String> {
    let sel = selector(css);
    scope
        .select(&sel)
        .next()
        .and_then(|element| element.value().attr("title"))
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .map(str::to_string)
}

fn attach_options(pending: &mut PendingRecord, options_cell: &ElementRef<'_>) {
    let raw_gname = title_of(options_cell, "td.geno").or_else(|| title_of(options_cell, "td.alto"));
    pending.gname = raw_gname
        .as_deref()
        .and_then(|title| Gname::parse(title).ok());
    pending.more_title = title_of(options_cell, "td.moro")
        .as_deref()
        .and_then(|title| DrugName::parse(title).ok());
    pending.image_hint = title_of(options_cell, "td.imigo");
}

/// Return all `<input type="hidden">` name/value pairs from a page.
#[must_use]
pub fn extract_hidden_fields(html: &str) -> HashMap<String, String> {
    DrugEyeHtmlParser.parse_hidden_fields(html)
}

/// Parse a `<table id="MyTable">` results table into records.
#[must_use]
pub fn parse_search_results(html: &str, base_url: &str) -> Vec<DrugRecord> {
    DrugEyeHtmlParser.search_results(html, base_url)
}

/// Parse the `apiforus/gi.aspx` details page.
#[must_use]
pub fn parse_details(html: &str, source_url: &str) -> DrugDetails {
    DrugEyeHtmlParser.details(html, source_url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selectors_are_valid() {
        for css in [
            "input[type=\"hidden\"]",
            "tr",
            "td",
            "table#MyTable",
            "table.opto",
            "td.geno",
            "td.alto",
            "td.moro",
            "td.imigo",
            "img",
        ] {
            let _ = selector(css);
        }
    }

    #[test]
    fn parses_minimal_results_and_image_src() {
        let html = concat!(
            "<table id=\"MyTable\">",
            "<tr><td>TEST DRUG</td><td>12</td></tr>",
            "<tr><td>GENERIC</td></tr>",
            "<tr><td>analgesic</td></tr>",
            "<tr><td>ACME</td></tr>",
            "<tr><td><table class='opto'><tr>",
            "<td class='geno' title='42'>similars</td>",
            "<td class='alto' title='42'>alternatives</td>",
            "<td class='moro' title='TEST DRUG'>more</td>",
            "<td class='imigo' title='HINT'>images</td>",
            "</tr></table></td></tr>",
            "</table>"
        );
        let records = DrugEyeHtmlParser.search_results(html, "http://example.test/app");
        assert_eq!(records.len(), 1);
        let record = &records[0];
        assert_eq!(record.name(), "TEST DRUG");
        assert_eq!(record.price(), Some("12"));
        assert_eq!(record.generic(), Some("GENERIC"));
        assert_eq!(record.category(), Some("analgesic"));
        assert_eq!(record.manufacturer(), Some("ACME"));
        assert_eq!(record.gname().map(Gname::as_str), Some("42"));
        assert_eq!(
            record.similars_url(),
            Some("http://example.test/app/drugeye-android-live-go.aspx?gname=42geno")
        );
        assert_eq!(
            record.image_url(),
            Some("http://example.test/drugeye_custom_images/12163167.jpg")
        );

        let parser = DrugEyeHtmlParser;
        let page_url = "http://example.test/app/drugeye-show-image.aspx?gname=12163167";
        assert_eq!(
            parser.image_src(
                "<img src=\"../../../drugeye_custom_images/12163167.jpg\">",
                page_url
            ),
            Some("http://example.test/drugeye_custom_images/12163167.jpg".to_string())
        );
        assert_eq!(parser.image_src("<html>no image</html>", page_url), None);
        assert_eq!(parser.image_src("<img src=\"   \">", page_url), None);
    }
}
