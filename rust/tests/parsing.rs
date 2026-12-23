//! Offline parsing tests against HTML captured from the live DrugEye site.

use drugeye_api::{
    build_image_url, compute_image_name, extract_hidden_fields, parse_details,
    parse_search_results, DrugEyeClient, DrugEyeConfig, DrugEyeError, Gname, DEFAULT_BASE_URL,
};

const SEARCH_HTML: &str = include_str!("../../tests/fixtures/search_paracetamol.html");
const DETAILS_HTML: &str = include_str!("../../tests/fixtures/gi_details.html");
const EMPTY_HTML: &str = include_str!("../../tests/fixtures/gi_empty.html");
const GNAME_HTML: &str = include_str!("../../tests/fixtures/gname_geno.html");

#[test]
fn extracts_aspnet_hidden_fields() {
    let fields = extract_hidden_fields(SEARCH_HTML);
    for key in ["__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION"] {
        assert!(fields.contains_key(key), "missing {key}");
    }
    assert!(fields["__VIEWSTATE"].len() > 100);
    assert_eq!(fields["__VIEWSTATEGENERATOR"], "6051C93C");
    assert!(fields["__EVENTVALIDATION"].len() > 20);
}

#[test]
fn parses_search_results() {
    let records = parse_search_results(SEARCH_HTML, DEFAULT_BASE_URL);
    assert_eq!(records.len(), 10);

    let first = &records[0];
    assert_eq!(first.name(), "PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF.");
    assert_eq!(first.price(), Some("27"));
    assert_eq!(first.price_number(), Some(27.0));
    assert_eq!(first.generic(), Some("PARACETAMOL(ACETAMINOPHEN)"));
    assert_eq!(first.category(), Some("antipyretic"));
    assert_eq!(first.manufacturer(), Some("GENESIS PHARMACEUTICALS"));
    assert_eq!(first.gname().map(Gname::as_str), Some("6307"));
    assert_eq!(first.more_title(), Some(first.name()));
    assert_eq!(first.image_hint(), Some("PARACETAGEN"));
    assert_eq!(
        first.more_url(),
        Some(
            "http://www.drugeye.pharorg.com/drugeyeapp/android-search/apiforus/gi.aspx?passed=\
             PARACETAGEN+1+GM%2F100ML+VIAL+FOR+I.V.+INF."
        )
    );
    assert_eq!(
        first.similars_url(),
        Some("http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx?gname=6307geno")
    );
    assert_eq!(
        first.alternatives_url(),
        Some("http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx?gname=6307alto")
    );
    assert_eq!(
        first.image_url(),
        Some("http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg")
    );
    assert_eq!(
        first.show_image_url(),
        Some("http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-show-image.aspx?gname=728139897")
    );

    let second = &records[1];
    assert_eq!(second.name(), "PARACETAMOL 500MG 20 TAB. B.P.80(N/A)");
    assert_eq!(second.price(), Some("1.5"));
    assert_eq!(second.gname().map(Gname::as_str), Some("7356"));
    assert_eq!(second.manufacturer(), Some("PHARCO"));
}

#[test]
fn empty_tables_yield_no_records() {
    assert!(parse_search_results(r#"<table id="MyTable"></table>"#, DEFAULT_BASE_URL).is_empty());
    assert!(
        parse_search_results("<html><body>no table</body></html>", DEFAULT_BASE_URL).is_empty()
    );
}

#[test]
fn parses_details() {
    let details = parse_details(DETAILS_HTML, "http://example.invalid/gi.aspx");
    assert_eq!(
        details.name(),
        Some("PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF.")
    );
    assert_eq!(details.price(), Some("27L.E"));
    assert_eq!(details.price_number(), Some(27.0));
    assert_eq!(details.category(), Some("antipyretic"));
    let description = details.description().expect("description");
    assert!(description.contains("Mechanism of Action of Paracetamol"));
    assert!(description.contains("Indications for Paracetamol"));
    assert_eq!(details.source_url(), "http://example.invalid/gi.aspx");
    assert_eq!(details.raw_html_length(), DETAILS_HTML.len());
    assert!(!details.is_empty());
}

#[test]
fn empty_details_page_is_empty() {
    let details = parse_details(EMPTY_HTML, "http://example.invalid/gi.aspx");
    assert!(details.is_empty());
    assert!(details.name().is_none());
    assert!(details.description().is_none());
    assert!(details.category().is_none());
}

#[test]
fn parses_gname_page() {
    let records = parse_search_results(GNAME_HTML, DEFAULT_BASE_URL);
    assert_eq!(records.len(), 95);
    assert_eq!(records[0].name(), "ANZOPTIMA 665 MG 24 MR TABS.");
    assert!(records[0].price().is_some());
    assert!(records[0].gname().is_some());
}

#[test]
fn computes_image_name_and_url() {
    assert_eq!(compute_image_name("6307").unwrap(), "728139897");
    assert_eq!(compute_image_name("7356").unwrap(), "986124663");
    assert_eq!(
        build_image_url("6307", DEFAULT_BASE_URL).unwrap(),
        "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    );
    assert_eq!(
        build_image_url(
            "6307",
            "https://www.drugeye.pharorg.com/drugeyeapp/android-search"
        )
        .unwrap(),
        "https://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    );
    assert!(compute_image_name("not-a-number").is_err());
    assert!(build_image_url("6307", "not a url").is_err());
}

#[tokio::test]
async fn rejects_empty_terms_and_unknown_buttons() {
    let mut client = DrugEyeClient::new().expect("client");
    for term in ["", "   "] {
        match client.search(term, "search").await {
            Err(DrugEyeError::InvalidInput(_)) => {}
            other => panic!("empty term should be rejected, got {other:?}"),
        }
    }
    match client.search("paracetamol", "nope").await {
        Err(DrugEyeError::InvalidInput(message)) => {
            assert!(message.contains("search"), "message: {message}");
        }
        other => panic!("unknown button should be rejected, got {other:?}"),
    }
    assert!(matches!(
        client.get_details("   ").await,
        Err(DrugEyeError::InvalidInput(_))
    ));
    assert!(matches!(
        client.get_similars("not-a-code").await,
        Err(DrugEyeError::InvalidInput(_))
    ));
    assert!(matches!(
        client.get_alternatives("").await,
        Err(DrugEyeError::InvalidInput(_))
    ));
    match client.get_image_info("abc", false).await {
        Err(DrugEyeError::InvalidInput(_)) => {}
        other => panic!("non-numeric gname should be rejected, got {other:?}"),
    }
}

#[test]
fn config_reads_explicit_values_and_defaults() {
    let config = DrugEyeConfig {
        base_url: "http://www.drugeye.pharorg.com/drugeyeapp/android-search/".to_string(),
        timeout: std::time::Duration::from_secs(5),
        connect_timeout: std::time::Duration::from_secs(2),
        max_attempts: 2,
        retry_backoff: std::time::Duration::from_millis(50),
        verify_tls: true,
        user_agent: "test-agent".to_string(),
    };
    let client = DrugEyeClient::with_config(config).expect("client");
    assert_eq!(
        client.base_url(),
        "http://www.drugeye.pharorg.com/drugeyeapp/android-search"
    );
    assert_eq!(client.config().max_attempts, 2);
}
