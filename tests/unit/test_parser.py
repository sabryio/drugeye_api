"""Offline parser tests using HTML captured from the live DrugEye site."""

from __future__ import annotations

from pathlib import Path

from drugeye.domain.urls import DEFAULT_BASE_URL
from drugeye.infrastructure.parser import DrugEyeHtmlParser
from tests.helpers import read_fixture


def test_parse_hidden_fields_includes_aspnet_state() -> None:
    parser = DrugEyeHtmlParser()
    fields = parser.parse_hidden_fields(read_fixture("search_paracetamol.html"))

    assert {"__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION"} <= set(fields)
    assert len(fields["__VIEWSTATE"]) > 100
    assert fields["__VIEWSTATEGENERATOR"] == "6051C93C"
    assert len(fields["__EVENTVALIDATION"]) > 20


def test_parse_search_results() -> None:
    parser = DrugEyeHtmlParser()
    records = parser.search_results(read_fixture("search_paracetamol.html"), DEFAULT_BASE_URL)
    assert len(records) == 10

    first = records[0]
    assert first.name == "PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF."
    assert first.price == "27"
    assert first.price_number == 27.0
    assert first.generic == "PARACETAMOL(ACETAMINOPHEN)"
    assert first.category == "antipyretic"
    assert first.manufacturer == "GENESIS PHARMACEUTICALS"
    assert first.gname == "6307"
    assert first.more_title == first.name
    assert first.image_hint == "PARACETAGEN"
    assert first.more_url == (
        f"{DEFAULT_BASE_URL}/apiforus/gi.aspx?passed="
        "PARACETAGEN%201%20GM%2F100ML%20VIAL%20FOR%20I.V.%20INF."
    )
    assert first.similars_url == (f"{DEFAULT_BASE_URL}/drugeye-android-live-go.aspx?gname=6307geno")
    assert first.alternatives_url == (
        f"{DEFAULT_BASE_URL}/drugeye-android-live-go.aspx?gname=6307alto"
    )
    assert first.image_url == "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    assert first.show_image_url == (f"{DEFAULT_BASE_URL}/drugeye-show-image.aspx?gname=728139897")

    second = records[1]
    assert second.name == "PARACETAMOL 500MG 20 TAB. B.P.80(N/A)"
    assert second.price == "1.5"
    assert second.gname == "7356"
    assert second.manufacturer == "PHARCO"


def test_empty_or_missing_results_table_yields_no_records() -> None:
    parser = DrugEyeHtmlParser()
    assert parser.search_results('<table id="MyTable"></table>', DEFAULT_BASE_URL) == []
    assert parser.search_results("<html><body>no table</body></html>", DEFAULT_BASE_URL) == []


def test_parse_details() -> None:
    parser = DrugEyeHtmlParser()
    details = parser.details(read_fixture("gi_details.html"), "http://example.invalid/gi.aspx")

    assert details.name == "PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF."
    assert details.price == "27L.E"
    assert details.price_number == 27.0
    assert details.category == "antipyretic"
    assert details.description is not None
    assert "Mechanism of Action of Paracetamol" in details.description
    assert "Indications for Paracetamol" in details.description
    assert not details.is_empty


def test_parse_file_based_fixture_details(fixtures_dir: Path) -> None:
    parser = DrugEyeHtmlParser()
    html = (fixtures_dir / "gi_details.html").read_text(encoding="utf-8")
    details = parser.details(html, "http://example.invalid/gi.aspx")
    assert details.source_url == "http://example.invalid/gi.aspx"
    assert details.raw_html_length == len(html)


def test_parse_empty_details_table() -> None:
    parser = DrugEyeHtmlParser()
    details = parser.details(read_fixture("gi_empty.html"), "http://example.invalid/gi.aspx")
    assert details.is_empty
    assert details.name is None
    assert details.description is None
    assert details.category is None


def test_parse_gname_page() -> None:
    parser = DrugEyeHtmlParser()
    records = parser.search_results(read_fixture("gname_geno.html"), DEFAULT_BASE_URL)
    assert len(records) == 95
    assert records[0].name == "ANZOPTIMA 665 MG 24 MR TABS."
    assert records[0].price is not None
    assert records[0].gname is not None


def test_image_src_resolves_relative_url() -> None:
    parser = DrugEyeHtmlParser()
    html = '<html><body><img src="../../../drugeye_custom_images/728139897.jpg"></body></html>'
    page_url = "http://example.test/app/drugeye-show-image.aspx?gname=728139897"
    assert parser.image_src(html, page_url) == (
        "http://example.test/drugeye_custom_images/728139897.jpg"
    )
    assert parser.image_src("<html><body>no image</body></html>", page_url) is None
    assert parser.image_src('<img src="   ">', page_url) is None
