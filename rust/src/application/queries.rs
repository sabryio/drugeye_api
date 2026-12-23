//! Validated application-layer inputs (use-case parameters).

use crate::domain::{DrugEyeError, Result, SearchButton};

/// A validated drug search request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchQuery {
    term: String,
    button: SearchButton,
}

impl SearchQuery {
    /// Validate raw search arguments, parsing the button case-insensitively.
    pub fn parse(term: &str, button: &str) -> Result<Self> {
        Self::new(term, SearchButton::parse(button)?)
    }

    /// Validate a search term with an already parsed button.
    pub fn new(term: &str, button: SearchButton) -> Result<Self> {
        let trimmed = term.trim();
        if trimmed.is_empty() {
            return Err(DrugEyeError::invalid_input("search term must not be empty"));
        }
        Ok(Self {
            term: trimmed.to_string(),
            button,
        })
    }

    /// Trimmed, non-empty search text.
    #[must_use]
    pub fn term(&self) -> &str {
        &self.term
    }

    /// Button to submit with the search.
    #[must_use]
    pub const fn button(&self) -> SearchButton {
        self.button
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_normalizes_search_queries() {
        let query = SearchQuery::parse("  paracetamol  ", " G ").unwrap();
        assert_eq!(query.term(), "paracetamol");
        assert_eq!(query.button(), SearchButton::G);

        let default = SearchQuery::new("paracetamol", SearchButton::Search).unwrap();
        assert_eq!(default.button(), SearchButton::Search);
    }

    #[test]
    fn rejects_blank_terms_and_unknown_buttons() {
        for term in ["", "   "] {
            assert!(SearchQuery::parse(term, "search").is_err());
        }
        assert!(SearchQuery::parse("paracetamol", "nope").is_err());
    }
}
