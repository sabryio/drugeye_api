"""Tests for pure domain URL and image helpers."""

from __future__ import annotations

from typing import cast

import pytest

from drugeye.domain.errors import InvalidInputError
from drugeye.domain.urls import (
    DEFAULT_BASE_URL,
    GnameKind,
    build_image_url,
    compute_image_name,
    details_url,
    gname_url,
    normalize_base_url,
    origin_of,
    search_page_url,
    show_image_url,
)


def test_normalize_base_url_trims_whitespace_and_slashes() -> None:
    assert normalize_base_url("  http://example.test/app///  ") == "http://example.test/app"
    with pytest.raises(InvalidInputError):
        normalize_base_url("   ")


def test_origin_of_handles_http_https_and_invalid_urls() -> None:
    assert origin_of("http://www.drugeye.pharorg.com/drugeyeapp/android-search") == (
        "http://www.drugeye.pharorg.com"
    )
    assert origin_of("https://example.test:8443/app/") == "https://example.test:8443"
    assert origin_of("not a url") == "http://www.drugeye.pharorg.com"


def test_compute_image_name_matches_site_javascript() -> None:
    assert compute_image_name("6307") == "728139897"
    assert compute_image_name(7356) == "986124663"
    assert compute_image_name(" 42 ") == "12163167"


@pytest.mark.parametrize("bad", ["", "   ", "abc", "-1", "12.5", "٦٣٠٧"])
def test_compute_image_name_rejects_non_numeric_gname(bad: str) -> None:
    with pytest.raises(InvalidInputError):
        compute_image_name(bad)


def test_build_image_url_uses_site_origin() -> None:
    assert (
        build_image_url("6307", DEFAULT_BASE_URL)
        == "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    )
    assert (
        build_image_url("6307", "https://www.drugeye.pharorg.com/drugeyeapp/android-search")
        == "https://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    )


def test_page_urls() -> None:
    base = "http://example.test/app/"
    assert search_page_url(base) == "http://example.test/app/drugeye-android-live-go.aspx"
    assert details_url(base, "PARACETAGEN 1 GM/100ML") == (
        "http://example.test/app/apiforus/gi.aspx?passed=PARACETAGEN%201%20GM%2F100ML"
    )
    assert gname_url(base, " 6307 ", "geno") == (
        "http://example.test/app/drugeye-android-live-go.aspx?gname=6307geno"
    )
    assert gname_url(base, "6307", "alto") == (
        "http://example.test/app/drugeye-android-live-go.aspx?gname=6307alto"
    )
    assert show_image_url(base, "728139897") == (
        "http://example.test/app/drugeye-show-image.aspx?gname=728139897"
    )


def test_gname_url_rejects_invalid_kind_or_code() -> None:
    with pytest.raises(InvalidInputError):
        gname_url(DEFAULT_BASE_URL, "6307", cast("GnameKind", "bogus"))
    with pytest.raises(InvalidInputError):
        gname_url(DEFAULT_BASE_URL, "not-a-code", "geno")


def test_invalid_input_error_is_a_value_error() -> None:
    assert issubclass(InvalidInputError, ValueError)
