"""Domain layer: pydantic models, errors, and pure URL helpers (no I/O)."""

from drugeye.domain.errors import (
    DrugEyeError,
    InvalidInputError,
    MissingViewStateError,
    UpstreamError,
)
from drugeye.domain.models import (
    DrugDetails,
    DrugRecord,
    ImageInfo,
    SearchButton,
    parse_price_number,
)
from drugeye.domain.urls import (
    DEFAULT_BASE_URL,
    build_image_url,
    compute_image_name,
    details_url,
    gname_url,
    normalize_base_url,
    origin_of,
    search_page_url,
    show_image_url,
)

__all__ = [
    "DEFAULT_BASE_URL",
    "DrugDetails",
    "DrugEyeError",
    "DrugRecord",
    "ImageInfo",
    "InvalidInputError",
    "MissingViewStateError",
    "SearchButton",
    "UpstreamError",
    "build_image_url",
    "compute_image_name",
    "details_url",
    "gname_url",
    "normalize_base_url",
    "origin_of",
    "parse_price_number",
    "search_page_url",
    "show_image_url",
]
