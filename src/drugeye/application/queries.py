"""Validated application-layer inputs (use-case parameters)."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from drugeye.domain.errors import InvalidInputError
from drugeye.domain.models import SearchButton


class SearchQuery(BaseModel):
    """A validated drug search request."""

    model_config = ConfigDict(frozen=True, str_strip_whitespace=True, extra="forbid")

    term: str = Field(min_length=1)
    button: SearchButton = SearchButton.SEARCH

    @field_validator("button", mode="before")
    @classmethod
    def _normalize_button(cls, value: object) -> object:
        """Allow case-insensitive button names such as ``"Search"`` or ``"G"``."""
        if isinstance(value, str):
            return value.strip().lower()
        return value


class GnameQuery(BaseModel):
    """A validated numeric DrugEye ``gname`` code."""

    model_config = ConfigDict(frozen=True, str_strip_whitespace=True, extra="forbid")

    gname: str = Field(min_length=1, pattern=r"^[0-9]+$")


class DrugNameQuery(BaseModel):
    """A validated drug name used to fetch a details page."""

    model_config = ConfigDict(frozen=True, str_strip_whitespace=True, extra="forbid")

    drug_name: str = Field(min_length=1)


def _describe(exc: ValidationError) -> str:
    parts: list[str] = []
    for error in exc.errors():
        location = ".".join(str(item) for item in error["loc"]) or "input"
        parts.append(f"{location}: {error['msg']}")
    return "; ".join(parts)


def parse_search_query(term: str, button: str | SearchButton = SearchButton.SEARCH) -> SearchQuery:
    """Validate raw search arguments, raising :class:`InvalidInputError` on failure."""
    try:
        return SearchQuery.model_validate({"term": term, "button": button})
    except ValidationError as exc:
        raise InvalidInputError(f"invalid search query: {_describe(exc)}") from exc


def parse_gname(gname: str) -> str:
    """Validate and return a numeric ``gname`` string."""
    try:
        return GnameQuery.model_validate({"gname": gname}).gname
    except ValidationError as exc:
        raise InvalidInputError(f"invalid gname: {_describe(exc)}") from exc


def parse_drug_name(drug_name: str) -> str:
    """Validate and return a non-empty drug name."""
    try:
        return DrugNameQuery.model_validate({"drug_name": drug_name}).drug_name
    except ValidationError as exc:
        raise InvalidInputError(f"invalid drug name: {_describe(exc)}") from exc
