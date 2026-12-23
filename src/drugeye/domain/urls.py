"""Pure URL and image-id helpers derived from the site's JavaScript.

This module contains protocol knowledge only: no network, parsing, or logging.
"""

from __future__ import annotations

from typing import Literal
from urllib.parse import quote, urlparse

from drugeye.domain.errors import InvalidInputError

DEFAULT_BASE_URL = "http://www.drugeye.pharorg.com/drugeyeapp/android-search"

SEARCH_PAGE = "drugeye-android-live-go.aspx"
DETAILS_PAGE = "apiforus/gi.aspx"
SHOW_IMAGE_PAGE = "drugeye-show-image.aspx"
CUSTOM_IMAGES_DIR = "drugeye_custom_images"

GnameKind = Literal["geno", "alto"]


def normalize_base_url(base_url: str) -> str:
    """Strip surrounding whitespace and trailing slashes from a base URL."""
    normalized = base_url.strip().rstrip("/")
    if not normalized:
        raise InvalidInputError("base URL must not be empty")
    return normalized


def origin_of(base_url: str) -> str:
    """Return ``scheme://netloc`` for a base URL (used for the Origin header)."""
    parsed = urlparse(normalize_base_url(base_url))
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return "http://www.drugeye.pharorg.com"


def search_page_url(base_url: str) -> str:
    """URL of the ASP.NET search page."""
    return f"{normalize_base_url(base_url)}/{SEARCH_PAGE}"


def details_url(base_url: str, drug_name: str) -> str:
    """URL of the "more" details page for a drug name."""
    return f"{normalize_base_url(base_url)}/{DETAILS_PAGE}?passed={quote(drug_name, safe='')}"


def gname_url(base_url: str, gname: str, kind: GnameKind) -> str:
    """URL of a ``?gname=<code>geno|alto`` page (similars / alternatives)."""
    if kind not in ("geno", "alto"):
        raise InvalidInputError("kind must be 'geno' or 'alto'")
    code = gname.strip()
    if not _is_ascii_digits(code):
        raise InvalidInputError(f"gname must be a numeric drug code, got {gname!r}")
    return f"{normalize_base_url(base_url)}/{SEARCH_PAGE}?gname={code}{kind}"


def _is_ascii_digits(value: str) -> bool:
    return bool(value) and value.isascii() and value.isdigit()


def compute_image_name(gname: str | int) -> str:
    """Compute the custom image id used by the page's JavaScript.

    JavaScript: ``imgnamee = (drugposo * drugposo * 18) + 12131415`` where
    ``drugposo`` is the numeric ``gname`` (the ``title`` of the opto cell).
    """
    raw = str(gname).strip()
    if not _is_ascii_digits(raw):
        raise InvalidInputError(f"gname must be a numeric drug code, got {gname!r}")
    n = int(raw)
    return str(n * n * 18 + 12_131_415)


def build_image_url(gname: str | int, base_url: str = DEFAULT_BASE_URL) -> str:
    """Build the direct custom-image URL: ``<origin>/drugeye_custom_images/<id>.jpg``."""
    image_name = compute_image_name(gname)
    origin = origin_of(base_url)
    return f"{origin}/{CUSTOM_IMAGES_DIR}/{image_name}.jpg"


def show_image_url(base_url: str, image_name: str) -> str:
    """URL of the page that renders a drug's custom image."""
    return f"{normalize_base_url(base_url)}/{SHOW_IMAGE_PAGE}?gname={quote(image_name, safe='')}"
