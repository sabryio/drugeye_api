"""Tests for pydantic-validated application queries."""

from __future__ import annotations

import pytest

from drugeye.application.queries import (
    parse_drug_name,
    parse_gname,
    parse_search_query,
)
from drugeye.domain.errors import InvalidInputError
from drugeye.domain.models import SearchButton


def test_search_query_strips_term_and_defaults_to_search_button() -> None:
    query = parse_search_query("  paracetamol  ")
    assert query.term == "paracetamol"
    assert query.button is SearchButton.SEARCH


def test_search_query_normalizes_button_names() -> None:
    assert parse_search_query("paracetamol", " G ").button is SearchButton.G
    assert parse_search_query("paracetamol", SearchButton.EX).button is SearchButton.EX


@pytest.mark.parametrize(
    ("term", "button"),
    [("", "search"), ("   ", "search"), ("paracetamol", "nope"), ("paracetamol", "")],
)
def test_search_query_rejects_invalid_input(term: str, button: str) -> None:
    with pytest.raises(InvalidInputError) as exc_info:
        parse_search_query(term, button)
    message = str(exc_info.value)
    assert ("term" in message) or ("button" in message)


def test_gname_query_strips_and_accepts_ascii_digits_only() -> None:
    assert parse_gname(" 6307 ") == "6307"
    for bad in ("", "   ", "63a7", "+6307", "-42", "٦٣٠٧"):
        with pytest.raises(InvalidInputError) as exc_info:
            parse_gname(bad)
        assert "gname" in str(exc_info.value)


def test_drug_name_query_strips_and_requires_text() -> None:
    assert parse_drug_name("  PARACETAGEN 1 GM  ") == "PARACETAGEN 1 GM"
    with pytest.raises(InvalidInputError) as exc_info:
        parse_drug_name("   ")
    assert "drug_name" in str(exc_info.value)
