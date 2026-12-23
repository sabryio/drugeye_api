"""Tests for the requests/BeautifulSoup catalog adapter using a fake transport."""

from __future__ import annotations

import pytest
from structlog.testing import capture_logs

from drugeye.domain.errors import MissingViewStateError, UpstreamError
from drugeye.domain.models import SearchButton
from drugeye.infrastructure.gateway import RequestsDrugCatalog
from drugeye.infrastructure.settings import DrugEyeSettings
from tests.fakes import FakeTransport, make_response
from tests.helpers import hidden_page, read_fixture, results_page

BASE = "http://example.test/app"
SEARCH_URL = f"{BASE}/drugeye-android-live-go.aspx"
SHOW_IMAGE_URL = f"{BASE}/drugeye-show-image.aspx?gname=12163167"


def _make_catalog(
    transport: FakeTransport,
    *,
    max_attempts: int = 2,
) -> tuple[RequestsDrugCatalog, list[float]]:
    settings = DrugEyeSettings(
        base_url="http://example.test/app/",
        timeout=5.0,
        connect_timeout=2.0,
        max_attempts=max_attempts,
        retry_backoff=0.0,
    )
    sleeps: list[float] = []
    catalog = RequestsDrugCatalog(settings, transport=transport, sleep=sleeps.append)
    return catalog, sleeps


def test_search_posts_form_refreshes_viewstate_and_maps_urls() -> None:
    fake = FakeTransport()
    fake.queue(
        make_response(hidden_page("initial")),
        make_response(hidden_page("refreshed") + results_page("TEST DRUG")),
    )
    catalog, sleeps = _make_catalog(fake)
    assert catalog.base_url == BASE

    records = catalog.search("paracetamol", SearchButton.SEARCH)

    assert sleeps == []
    assert len(fake.sessions) == 1
    assert len(fake.calls) == 2

    get_call, post_call = fake.calls
    assert get_call.method == "GET"
    assert get_call.url == SEARCH_URL
    assert get_call.session is fake.sessions[0]
    assert get_call.data is None

    assert post_call.method == "POST"
    assert post_call.url == SEARCH_URL
    assert post_call.session is fake.sessions[0]
    assert post_call.headers == {"Referer": SEARCH_URL, "Origin": "http://example.test"}
    assert post_call.data == {
        "__VIEWSTATE": "initial",
        "__VIEWSTATEGENERATOR": "GEN",
        "ttt": "paracetamol",
        "TttHelper": "drug eye welcome you",
        "b1": "search",
    }

    assert len(records) == 1
    record = records[0]
    assert record.name == "TEST DRUG"
    assert record.price == "12"
    assert record.generic == "GENERIC"
    assert record.category == "analgesic"
    assert record.manufacturer == "ACME"
    assert record.gname == "42"
    assert record.more_title == "TEST DRUG"
    assert record.image_hint == "HINT"
    assert record.more_url == f"{BASE}/apiforus/gi.aspx?passed=TEST%20DRUG"
    assert record.similars_url == f"{SEARCH_URL}?gname=42geno"
    assert record.alternatives_url == f"{SEARCH_URL}?gname=42alto"
    assert record.image_url == "http://example.test/drugeye_custom_images/12163167.jpg"
    assert record.show_image_url == SHOW_IMAGE_URL

    # The next search reuses the refreshed hidden fields and does not GET again.
    fake.queue(make_response(results_page("OTHER DRUG")))
    second = catalog.search("other", SearchButton.G)

    assert [record.name for record in second] == ["OTHER DRUG"]
    assert len(fake.calls) == 3
    third_call = fake.calls[2]
    assert third_call.method == "POST"
    assert third_call.data is not None
    assert third_call.data["__VIEWSTATE"] == "refreshed"
    assert third_call.data["ttt"] == "other"
    assert third_call.data["BG"] == "G"
    assert "b1" not in third_call.data


def test_search_missing_viewstate_raises() -> None:
    fake = FakeTransport()
    fake.queue(make_response("<html><body>no hidden fields</body></html>"))
    catalog, _ = _make_catalog(fake)

    with pytest.raises(MissingViewStateError, match="__VIEWSTATE"):
        catalog.search("paracetamol", SearchButton.SEARCH)

    assert len(fake.calls) == 1


def test_get_details_calls_gi_page_and_uses_final_response_url() -> None:
    fake = FakeTransport()
    final_url = f"{BASE}/apiforus/gi.aspx?passed=PARACETAGEN+1+GM"
    fake.queue(make_response(read_fixture("gi_details.html"), url=final_url))
    catalog, _ = _make_catalog(fake)

    details = catalog.get_details("PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF.")

    assert len(fake.calls) == 1
    call = fake.calls[0]
    assert call.method == "GET"
    assert call.url == (
        f"{BASE}/apiforus/gi.aspx?passed=PARACETAGEN%201%20GM%2F100ML%20VIAL%20FOR%20I.V.%20INF."
    )
    assert call.headers == {"Referer": SEARCH_URL}
    assert details.name == "PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF."
    assert details.price == "27L.E"
    assert details.category == "antipyretic"
    assert details.source_url == final_url
    assert details.description is not None
    assert "Mechanism of Action of Paracetamol" in details.description


def test_similars_retries_empty_table_with_fresh_session() -> None:
    fake = FakeTransport()
    fake.queue(
        make_response('<table id="MyTable"></table>'),
        make_response(read_fixture("gname_geno.html")),
    )
    catalog, sleeps = _make_catalog(fake)

    with capture_logs() as logs:
        records = catalog.get_similars("6307")

    assert len(records) == 95
    assert records[0].name == "ANZOPTIMA 665 MG 24 MR TABS."
    assert sleeps == [0.7]
    assert len(fake.calls) == 2
    first, second = fake.calls
    assert first.method == "GET"
    assert first.url == f"{SEARCH_URL}?gname=6307geno"
    assert first.headers == {"Referer": SEARCH_URL}
    assert second.url == first.url
    assert len(fake.sessions) == 3
    assert first.session is not second.session
    assert first.session is not fake.sessions[0]
    assert second.session is not fake.sessions[0]

    empty_events = [entry for entry in logs if entry["event"] == "drugeye.gname.empty_table"]
    assert len(empty_events) == 1
    assert empty_events[0]["attempt"] == 1
    assert empty_events[0]["max_attempts"] == 2
    assert empty_events[0]["will_retry"] is True
    assert empty_events[0]["kind"] == "geno"


def test_similars_returns_empty_after_all_attempts() -> None:
    fake = FakeTransport()
    fake.queue(
        make_response('<table id="MyTable"></table>'),
        make_response('<table id="MyTable"></table>'),
    )
    catalog, sleeps = _make_catalog(fake)

    with capture_logs() as logs:
        records = catalog.get_similars("6307")

    assert records == []
    assert sleeps == [0.7]
    empty_events = [entry for entry in logs if entry["event"] == "drugeye.gname.empty_table"]
    assert [entry["attempt"] for entry in empty_events] == [1, 2]
    assert [entry["will_retry"] for entry in empty_events] == [True, False]


def test_alternatives_fetch_the_alto_page() -> None:
    fake = FakeTransport()
    fake.queue(make_response(results_page("ALT DRUG", gname="42")))
    catalog, sleeps = _make_catalog(fake)

    records = catalog.get_alternatives("42")

    assert [record.name for record in records] == ["ALT DRUG"]
    assert fake.calls[0].url == f"{SEARCH_URL}?gname=42alto"
    assert sleeps == []


def test_image_info_reads_show_page_and_checks_head_on_demand() -> None:
    fake = FakeTransport()
    fake.exists_result = True
    fake.queue(
        make_response(
            '<img src="../../../drugeye_custom_images/12163167.jpg">',
            url=SHOW_IMAGE_URL,
        )
    )
    catalog, _ = _make_catalog(fake)

    info = catalog.get_image_info("42", check_exists=True)

    assert info.gname == "42"
    assert info.image_name == "12163167"
    assert info.image_url == "http://example.test/drugeye_custom_images/12163167.jpg"
    assert info.show_image_url == SHOW_IMAGE_URL
    assert info.rendered_src == "http://example.test/drugeye_custom_images/12163167.jpg"
    assert info.exists is True
    assert fake.calls[0].url == SHOW_IMAGE_URL
    assert fake.calls[0].method == "GET"
    assert fake.exists_calls == [info.image_url]

    # Without check_exists, no HEAD request is made.
    fake.queue(make_response("<html><body><img src='/x.jpg'></body></html>", url=SHOW_IMAGE_URL))
    unchecked = catalog.get_image_info("42")
    assert unchecked.exists is None
    assert unchecked.rendered_src == "http://example.test/x.jpg"
    assert len(fake.exists_calls) == 1


def test_image_info_survives_show_page_failure() -> None:
    fake = FakeTransport()
    fake.queue(UpstreamError("show page down", url=SHOW_IMAGE_URL, attempts=2))
    catalog, _ = _make_catalog(fake)

    with capture_logs() as logs:
        info = catalog.get_image_info("42", check_exists=True)

    assert info.image_name == "12163167"
    assert info.rendered_src is None
    assert info.exists is False
    assert fake.exists_calls == [info.image_url]
    warnings = [entry for entry in logs if entry["event"] == "drugeye.image.show_page_failed"]
    assert len(warnings) == 1
    assert warnings[0]["gname"] == "42"
    assert warnings[0]["error"] == "show page down"
