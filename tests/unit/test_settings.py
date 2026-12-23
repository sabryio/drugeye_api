"""Tests for pydantic-settings configuration."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from pydantic import ValidationError

from drugeye.domain.urls import DEFAULT_BASE_URL
from drugeye.infrastructure.settings import DEFAULT_USER_AGENT, DrugEyeSettings


@pytest.fixture(autouse=True)
def _clean_drugeye_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in list(os.environ):
        if key.upper().startswith("DRUGEYE_"):
            monkeypatch.delenv(key, raising=False)


def test_defaults() -> None:
    settings = DrugEyeSettings()
    assert settings.base_url == DEFAULT_BASE_URL
    assert settings.timeout == 20.0
    assert settings.connect_timeout == 8.0
    assert settings.max_attempts == 6
    assert settings.retry_backoff == 0.8
    assert settings.verify_tls is True
    assert settings.user_agent == DEFAULT_USER_AGENT
    assert settings.log_level == "INFO"
    assert settings.log_json is False


def test_env_prefix_maps_and_parses_types(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DRUGEYE_BASE_URL", "https://example.test/app/")
    monkeypatch.setenv("DRUGEYE_TIMEOUT", "12.5")
    monkeypatch.setenv("DRUGEYE_CONNECT_TIMEOUT", "4")
    monkeypatch.setenv("DRUGEYE_MAX_ATTEMPTS", "3")
    monkeypatch.setenv("DRUGEYE_RETRY_BACKOFF", "0.25")
    monkeypatch.setenv("DRUGEYE_VERIFY_TLS", "0")
    monkeypatch.setenv("DRUGEYE_USER_AGENT", "custom-agent/1.0")
    monkeypatch.setenv("DRUGEYE_LOG_LEVEL", "DEBUG")
    monkeypatch.setenv("DRUGEYE_LOG_JSON", "true")

    settings = DrugEyeSettings()
    assert settings.base_url == "https://example.test/app/"
    assert settings.timeout == 12.5
    assert settings.connect_timeout == 4.0
    assert settings.max_attempts == 3
    assert settings.retry_backoff == 0.25
    assert settings.verify_tls is False
    assert settings.user_agent == "custom-agent/1.0"
    assert settings.log_level == "DEBUG"
    assert settings.log_json is True


def test_dotenv_file_is_loaded_from_cwd() -> None:
    Path(".env").write_text(
        "DRUGEYE_TIMEOUT=9\nDRUGEYE_USER_AGENT=dotenv-agent\nDRUGEYE_LOG_LEVEL=WARNING\n",
        encoding="utf-8",
    )
    settings = DrugEyeSettings()
    assert settings.timeout == 9.0
    assert settings.user_agent == "dotenv-agent"
    assert settings.log_level == "WARNING"


def test_environment_overrides_dotenv_and_explicit_args_override_both(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    Path(".env").write_text("DRUGEYE_TIMEOUT=9\n", encoding="utf-8")
    monkeypatch.setenv("DRUGEYE_TIMEOUT", "7")
    assert DrugEyeSettings().timeout == 7.0
    assert DrugEyeSettings(timeout=11.0).timeout == 11.0


@pytest.mark.parametrize(
    "kwargs",
    [
        {"timeout": 0},
        {"connect_timeout": -1},
        {"max_attempts": 0},
        {"retry_backoff": -0.5},
        {"verify_tls": "maybe"},
    ],
)
def test_invalid_settings_are_rejected(kwargs: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        DrugEyeSettings.model_validate(kwargs)
