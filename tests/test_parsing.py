"""Offline parsing tests using HTML captured from the live DrugEye site."""

from __future__ import annotations

from pathlib import Path

from api_client import DEFAULT_BASE_URL, DrugEyeClient

FIXTURES = Path(__file__).parent / "fixtures"


def _read(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_extract_hidden_fields_handles_aspnet_state() -> None:
    html = _read("search_paracetamol.html")
    fields = DrugEyeClient._extract_hidden_fields(html)
    assert set(("__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION")) <= set(fields)
    assert len(fields["__VIEWSTATE"]) > 100
    assert fields["__VIEWSTATEGENERATOR"] == "6051C93C"
    assert len(fields["__EVENTVALIDATION"]) > 20


def test_parse_search_results() -> None:
    records = DrugEyeClient._parse_search_results(_read("search_paracetamol.html"), DEFAULT_BASE_URL)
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
    assert first.similars_url == f"{DEFAULT_BASE_URL}/drugeye-android-live-go.aspx?gname=6307geno"
    assert first.alternatives_url == f"{DEFAULT_BASE_URL}/drugeye-android-live-go.aspx?gname=6307alto"
    assert first.image_url == "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    assert first.show_image_url == f"{DEFAULT_BASE_URL}/drugeye-show-image.aspx?gname=728139897"

    second = records[1]
    assert second.name == "PARACETAMOL 500MG 20 TAB. B.P.80(N/A)"
    assert second.price == "1.5"
    assert second.gname == "7356"
    assert second.manufacturer == "PHARCO"


def test_parse_empty_search_table() -> None:
    html = '<table id="MyTable"></table>'
    assert DrugEyeClient._parse_search_results(html, DEFAULT_BASE_URL) == []
    assert DrugEyeClient._parse_search_results("<html><body>no table</body></html>", DEFAULT_BASE_URL) == []


def test_parse_details() -> None:
    client = DrugEyeClient()
    details = client._parse_details(_read("gi_details.html"), "http://example.invalid/gi.aspx")
    assert details.name == "PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF."
    assert details.price == "27L.E"
    assert details.price_number == 27.0
    assert details.category == "antipyretic"
    assert details.description is not None
    assert "Mechanism of Action of Paracetamol" in details.description
    assert "Indications for Paracetamol" in details.description
    assert not details.is_empty


def test_parse_empty_details_table() -> None:
    client = DrugEyeClient()
    details = client._parse_details(_read("gi_empty.html"), "http://example.invalid/gi.aspx")
    assert details.is_empty
    assert details.name is None
    assert details.description is None
    assert details.category is None


def test_parse_gname_page() -> None:
    records = DrugEyeClient._parse_search_results(_read("gname_geno.html"), DEFAULT_BASE_URL)
    assert len(records) == 95
    assert records[0].name == "ANZOPTIMA 665 MG 24 MR TABS."
    assert records[0].price is not None
    assert records[0].gname is not None


def test_compute_image_name_and_url() -> None:
    assert DrugEyeClient.compute_image_name("6307") == "728139897"
    assert DrugEyeClient.compute_image_name(7356) == "986124663"
    assert (
        DrugEyeClient.build_image_url("6307", DEFAULT_BASE_URL)
        == "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    )
    https_url = DrugEyeClient.build_image_url(
        "6307", "https://www.drugeye.pharorg.com/drugeyeapp/android-search"
    )
    assert https_url == "https://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"


def test_unknown_button_and_empty_term_are_rejected() -> None:
    client = DrugEyeClient()
    for bad in ("", "   "):
        try:
            client.search(bad)
        except ValueError:
            pass
        else:  # pragma: no cover
            raise AssertionError("empty term should raise ValueError")
    try:
        client.search("paracetamol", button="nope")
    except ValueError:
        pass
    else:  # pragma: no cover
        raise AssertionError("unknown button should raise ValueError")
