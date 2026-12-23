"""Runtime configuration for the DrugEye infrastructure adapters."""

from __future__ import annotations

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from drugeye.domain.urls import DEFAULT_BASE_URL

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


class DrugEyeSettings(BaseSettings):
    """Settings read from ``DRUGEYE_*`` environment variables or a ``.env`` file.

    Environment variables take precedence over the ``.env`` file; explicit
    keyword arguments take precedence over both.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        env_prefix="DRUGEYE_",
        extra="ignore",
        frozen=True,
        case_sensitive=False,
    )

    base_url: str = DEFAULT_BASE_URL
    timeout: float = Field(default=20.0, gt=0)
    connect_timeout: float = Field(default=8.0, gt=0)
    max_attempts: int = Field(default=6, ge=1)
    retry_backoff: float = Field(default=0.8, ge=0)
    verify_tls: bool = True
    user_agent: str = DEFAULT_USER_AGENT
    log_level: str = "INFO"
    log_json: bool = False
