"""Tests for pydantic domain models."""

from __future__ import annotations

from typing import Protocol, cast

import pytest
from pydantic import ValidationError

from drugeye.domain.models import (
    DrugDetails,
    DrugRecord,
    ImageInfo,
    SearchButton,
    parse_price_number,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("27L.E", 27.0),
        ("1.5", 1.5),
        (" 32 ", 32.0),
        ("N/A", None),
        ("", None),
        (None, None),
    ],
)
def test_parse_price_number(raw: str | None, expected: float | None) -> None:
    assert parse_price_number(raw) == expected


class _WritableRecord(Protocol):
    name: str


def test_drug_record_is_frozen_and_serializes() -> None:
    record = DrugRecord(name="PARACETAMOL", price="27L.E", gname="6307")

    assert record.price_number == 27.0
    assert record.generic is None
    payload = record.to_dict()
    assert payload == record.model_dump()
    assert payload["name"] == "PARACETAMOL"
    assert set(payload) == set(DrugRecord.model_fields)

    writable = cast(_WritableRecord, record)
    with pytest.raises(ValidationError):
        writable.name = "OTHER"


def test_drug_record_validates_field_types() -> None:
    with pytest.raises(ValidationError):
        DrugRecord.model_validate({"name": 123})
    with pytest.raises(ValidationError):
        DrugRecord.model_validate({"price": "27"})


def test_drug_details_emptiness_and_price() -> None:
    empty = DrugDetails(source_url="http://example.test/gi.aspx", raw_html_length=0)
    assert empty.is_empty
    assert empty.price_number is None

    full = DrugDetails(
        name="PARACETAGEN 1 GM/100ML VIAL FOR I.V. INF.",
        price="27L.E",
        description="About Paracetamol\nMechanism of Action",
        category="antipyretic",
        source_url="http://example.test/gi.aspx",
        raw_html_length=1234,
    )
    assert not full.is_empty
    assert full.price_number == 27.0
    assert full.to_dict()["category"] == "antipyretic"


def test_image_info_serializes_all_fields() -> None:
    info = ImageInfo(
        gname="6307",
        image_name="728139897",
        image_url="http://example.test/drugeye_custom_images/728139897.jpg",
        show_image_url="http://example.test/drugeye-show-image.aspx?gname=728139897",
        rendered_src="http://example.test/drugeye_custom_images/728139897.jpg",
        exists=False,
    )
    payload = info.to_dict()
    assert payload["exists"] is False
    assert payload["image_name"] == "728139897"


@pytest.mark.parametrize("value", ["search", "ex", "g", "p", "ph", "help"])
def test_search_button_values(value: str) -> None:
    assert SearchButton(value).value == value
