"""Tests for the composition root and the legacy ``api_client`` facade."""

from __future__ import annotations

import pytest
from api_client import (
    DEFAULT_BASE_URL,
    DrugEyeClient,
    build_image_url,
    compute_image_name,
)
from pydantic import ValidationError

from drugeye import DrugEyeService, create_catalog, create_client
from drugeye.infrastructure.settings import DrugEyeSettings


def test_create_catalog_uses_settings_and_normalizes_base_url() -> None:
    catalog = create_catalog(DrugEyeSettings(base_url="http://example.test/app/"))
    assert catalog.base_url == "http://example.test/app"


def test_create_client_returns_service() -> None:
    service = create_client(DrugEyeSettings())
    assert isinstance(service, DrugEyeService)


def test_legacy_facade_constructs_service_with_overrides() -> None:
    client = DrugEyeClient(
        base_url="http://example.test/legacy/",
        timeout=5.0,
        connect_timeout=2.0,
        max_attempts=2,
        retry_backoff=0.0,
        verify_tls=False,
        user_agent="legacy-agent/1.0",
    )

    assert isinstance(client, DrugEyeService)
    assert client.BUTTONS["search"] == ("b1", "search")
    assert client.BUTTONS["g"] == ("BG", "G")
    assert client.compute_image_name("6307") == "728139897"
    assert client.build_image_url("6307", DEFAULT_BASE_URL) == (
        "http://www.drugeye.pharorg.com/drugeye_custom_images/728139897.jpg"
    )
    assert compute_image_name("7356") == "986124663"
    assert build_image_url("6307", DEFAULT_BASE_URL) == client.build_image_url(
        "6307", DEFAULT_BASE_URL
    )


def test_legacy_facade_rejects_invalid_overrides() -> None:
    with pytest.raises(ValidationError):
        DrugEyeClient(max_attempts=0)
