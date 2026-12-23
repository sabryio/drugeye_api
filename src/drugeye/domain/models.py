"""Pydantic domain models returned by the DrugEye client."""

from __future__ import annotations

import re
from enum import StrEnum

from pydantic import BaseModel, ConfigDict

_PRICE_NUMBER_RE = re.compile(r"\d+(?:\.\d+)?")


class SearchButton(StrEnum):
    """Submit buttons exposed by the ASP.NET search form."""

    SEARCH = "search"
    EX = "ex"
    G = "g"
    P = "p"
    PH = "ph"
    HELP = "help"


def parse_price_number(price: str | None) -> float | None:
    """Extract the leading numeric part of a price string.

    Examples:
        ``"27L.E"`` -> ``27.0``; ``"1.5"`` -> ``1.5``; ``None`` -> ``None``.
    """
    if not price:
        return None
    match = _PRICE_NUMBER_RE.search(price)
    return float(match.group(0)) if match else None


class DrugRecord(BaseModel):
    """A single drug row from a search, similars, or alternatives table."""

    model_config = ConfigDict(frozen=True)

    name: str
    price: str | None = None
    generic: str | None = None
    category: str | None = None
    manufacturer: str | None = None
    gname: str | None = None
    more_title: str | None = None
    image_hint: str | None = None
    more_url: str | None = None
    similars_url: str | None = None
    alternatives_url: str | None = None
    image_url: str | None = None
    show_image_url: str | None = None

    @property
    def price_number(self) -> float | None:
        """Numeric part of :attr:`price`, if any."""
        return parse_price_number(self.price)

    def to_dict(self) -> dict[str, object]:
        """Return a plain dictionary (kept for parity with the 0.1 client)."""
        return self.model_dump()


class DrugDetails(BaseModel):
    """Fields from the ``apiforus/gi.aspx?passed=<drug name>`` details page."""

    model_config = ConfigDict(frozen=True)

    name: str | None = None
    price: str | None = None
    description: str | None = None
    category: str | None = None
    source_url: str
    raw_html_length: int

    @property
    def is_empty(self) -> bool:
        """Whether the page contained no drug data (unknown drug name)."""
        return not any((self.name, self.price, self.description, self.category))

    @property
    def price_number(self) -> float | None:
        """Numeric part of :attr:`price`, if any."""
        return parse_price_number(self.price)

    def to_dict(self) -> dict[str, object]:
        """Return a plain dictionary (kept for parity with the 0.1 client)."""
        return self.model_dump()


class ImageInfo(BaseModel):
    """Custom image URLs for a numeric ``gname`` and optional existence result."""

    model_config = ConfigDict(frozen=True)

    gname: str
    image_name: str
    image_url: str
    show_image_url: str
    rendered_src: str | None = None
    exists: bool | None = None

    def to_dict(self) -> dict[str, object]:
        """Return a plain dictionary (kept for parity with the 0.1 client)."""
        return self.model_dump()
