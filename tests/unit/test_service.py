"""Tests for the application service (use cases, validation, structured logs)."""

from __future__ import annotations

import pytest
from structlog.testing import EventDict, capture_logs

from drugeye.application.service import DrugEyeService
from drugeye.domain.errors import InvalidInputError, UpstreamError
from drugeye.domain.models import DrugDetails, DrugRecord, SearchButton
from tests.fakes import FakeCatalog


def _service() -> tuple[DrugEyeService, FakeCatalog]:
    fake = FakeCatalog()
    return DrugEyeService(fake), fake


def _events(logs: list[EventDict]) -> dict[str, EventDict]:
    return {str(entry["event"]): entry for entry in logs if "event" in entry}


def test_search_normalizes_input_delegates_and_logs() -> None:
    service, fake = _service()
    fake.search_result = [DrugRecord(name="A"), DrugRecord(name="B")]

    with capture_logs() as logs:
        records = service.search("  paracetamol ", button=" G ")

    assert [record.name for record in records] == ["A", "B"]
    assert fake.search_calls == [("paracetamol", SearchButton.G)]
    events = _events(logs)
    assert events["drugeye.search.started"]["term"] == "paracetamol"
    assert events["drugeye.search.started"]["button"] == "g"
    completed = events["drugeye.search.completed"]
    assert completed["term"] == "paracetamol"
    assert completed["button"] == "g"
    assert completed["result_count"] == 2
    assert isinstance(completed["duration_ms"], float)
    assert completed["log_level"] == "info"


def test_search_defaults_to_the_search_button() -> None:
    service, fake = _service()
    service.search("paracetamol")
    assert fake.search_calls == [("paracetamol", SearchButton.SEARCH)]


def test_search_failure_logs_and_reraises() -> None:
    service, fake = _service()
    error = UpstreamError("site down", url="http://example.test", attempts=6)
    fake.error = error

    with capture_logs() as logs, pytest.raises(UpstreamError) as exc_info:
        service.search("paracetamol")

    assert exc_info.value is error
    failed = _events(logs)["drugeye.search.failed"]
    assert failed["error"] == "site down"
    assert failed["term"] == "paracetamol"
    assert isinstance(failed["duration_ms"], float)
    assert failed["log_level"] == "error"


@pytest.mark.parametrize(
    ("term", "button"),
    [("", "search"), ("   ", "search"), ("paracetamol", "bogus")],
)
def test_search_invalid_input_raises_before_catalog_call(term: str, button: str) -> None:
    service, fake = _service()
    with pytest.raises(InvalidInputError):
        service.search(term, button=button)
    assert fake.search_calls == []


def test_details_for_record_prefers_more_title_and_falls_back_to_name() -> None:
    service, fake = _service()
    fake.details_result = DrugDetails(
        name="PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF.",
        price="27L.E",
        description="About Paracetamol",
        category="antipyretic",
        source_url="http://example.test/gi.aspx",
        raw_html_length=100,
    )

    with capture_logs() as logs:
        details = service.get_details_for_record(DrugRecord(name="Name", more_title="More Title"))

    assert details.name == "PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF."
    assert fake.details_calls == ["More Title"]
    completed = _events(logs)["drugeye.details.completed"]
    assert completed["drug_name"] == "More Title"
    assert completed["is_empty"] is False

    fake.details_calls.clear()
    service.get_details_for_record(DrugRecord(name="Fallback Name"))
    assert fake.details_calls == ["Fallback Name"]


def test_get_details_rejects_blank_name() -> None:
    service, fake = _service()
    with pytest.raises(InvalidInputError) as exc_info:
        service.get_details("   ")
    assert "drug_name" in str(exc_info.value)
    assert fake.details_calls == []


def test_get_details_failure_logs_and_reraises() -> None:
    service, fake = _service()
    fake.error = UpstreamError("details down")

    with capture_logs() as logs, pytest.raises(UpstreamError):
        service.get_details("PARACETAMOL")

    failed = _events(logs)["drugeye.details.failed"]
    assert failed["error"] == "details down"
    assert failed["drug_name"] == "PARACETAMOL"


def test_gname_use_cases_delegate_and_log() -> None:
    service, fake = _service()
    fake.similars_result = [DrugRecord(name="S1")]
    fake.alternatives_result = [DrugRecord(name="A1"), DrugRecord(name="A2")]

    with capture_logs() as logs:
        similars = service.get_similars(" 42 ")
        alternatives = service.get_alternatives("42")

    assert [record.name for record in similars] == ["S1"]
    assert [record.name for record in alternatives] == ["A1", "A2"]
    assert fake.similars_calls == ["42"]
    assert fake.alternatives_calls == ["42"]
    events = _events(logs)
    sim = events["drugeye.similars.completed"]
    assert sim["gname"] == "42"
    assert sim["kind"] == "geno"
    assert sim["result_count"] == 1
    alt = events["drugeye.alternatives.completed"]
    assert alt["gname"] == "42"
    assert alt["kind"] == "alto"
    assert alt["result_count"] == 2


@pytest.mark.parametrize("bad_gname", ["", "   ", "abc", "63a7", "٦٣٠٧"])
def test_gname_use_cases_reject_invalid_codes(bad_gname: str) -> None:
    service, fake = _service()
    for method in (service.get_similars, service.get_alternatives):
        with pytest.raises(InvalidInputError) as exc_info:
            method(bad_gname)
        assert "gname" in str(exc_info.value)
    assert fake.similars_calls == []
    assert fake.alternatives_calls == []


@pytest.mark.parametrize(
    ("method_name", "fail_on", "event"),
    [
        ("get_similars", "similars", "drugeye.similars.failed"),
        ("get_alternatives", "alternatives", "drugeye.alternatives.failed"),
    ],
)
def test_gname_failures_log_and_reraise(method_name: str, fail_on: str, event: str) -> None:
    service, fake = _service()
    fake.error = UpstreamError("site down")
    fake.fail_on = fail_on
    method = service.get_similars if method_name == "get_similars" else service.get_alternatives

    with capture_logs() as logs, pytest.raises(UpstreamError):
        method("42")

    failed = _events(logs)[event]
    assert failed["error"] == "site down"
    assert failed["gname"] == "42"


def test_get_image_info_delegates_and_logs() -> None:
    service, fake = _service()
    fake.image_result = fake.image_result.model_copy(update={"exists": True})

    with capture_logs() as logs:
        info = service.get_image_info(" 6307 ", check_exists=True)

    assert info.exists is True
    assert fake.image_calls == [("6307", True)]
    completed = _events(logs)["drugeye.image.completed"]
    assert completed["gname"] == "6307"
    assert completed["image_name"] == "728139897"
    assert completed["image_url"] == info.image_url
    assert completed["exists"] is True
    assert isinstance(completed["duration_ms"], float)


def test_get_image_info_rejects_invalid_gname() -> None:
    service, fake = _service()
    with pytest.raises(InvalidInputError):
        service.get_image_info("not-numeric")
    assert fake.image_calls == []


def test_get_image_info_failure_logs_and_reraises() -> None:
    service, fake = _service()
    fake.error = UpstreamError("image down")

    with capture_logs() as logs, pytest.raises(UpstreamError):
        service.get_image_info("6307")

    failed: dict[str, object] = dict(_events(logs)["drugeye.image.failed"])
    assert failed["error"] == "image down"
    assert failed["gname"] == "6307"
