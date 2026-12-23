"""Backward-compatible facade for the original single-module DrugEye client.

New code should import from :mod:`drugeye`::

    from drugeye import DrugEyeService, create_client

The names below preserve the pre-0.2 API (``DrugEyeClient(...)``, models, URL
helpers, and errors) so existing scripts and the README examples keep working.
"""

from __future__ import annotations

from typing import ClassVar

from drugeye.application.service import DrugEyeService
from drugeye.domain.errors import (
    DrugEyeError,
    InvalidInputError,
    MissingViewStateError,
    UpstreamError,
)
from drugeye.domain.models import DrugDetails, DrugRecord, ImageInfo, SearchButton
from drugeye.domain.urls import DEFAULT_BASE_URL, build_image_url, compute_image_name
from drugeye.factory import create_catalog
from drugeye.infrastructure.gateway import BUTTON_FIELDS
from drugeye.infrastructure.logging import configure_logging
from drugeye.infrastructure.settings import DEFAULT_USER_AGENT, DrugEyeSettings


class DrugEyeClient(DrugEyeService):
    """Legacy-constructor convenience client wired to the live site.

    Prefer :func:`drugeye.create_client` (or :class:`drugeye.DrugEyeService`
    with an injected :class:`drugeye.DrugCatalog`) in new code.
    """

    BUTTONS: ClassVar[dict[str, tuple[str, str]]] = {
        "search": BUTTON_FIELDS[SearchButton.SEARCH],
        "ex": BUTTON_FIELDS[SearchButton.EX],
        "g": BUTTON_FIELDS[SearchButton.G],
        "p": BUTTON_FIELDS[SearchButton.P],
        "ph": BUTTON_FIELDS[SearchButton.PH],
        "help": BUTTON_FIELDS[SearchButton.HELP],
    }

    def __init__(
        self,
        base_url: str | None = None,
        *,
        timeout: float | None = None,
        connect_timeout: float | None = None,
        max_attempts: int | None = None,
        retry_backoff: float | None = None,
        verify_tls: bool | None = None,
        user_agent: str | None = None,
    ) -> None:
        """Build settings from the environment plus explicit overrides."""
        base_settings = DrugEyeSettings()
        overrides: dict[str, object] = {
            key: value
            for key, value in {
                "base_url": base_url,
                "timeout": timeout,
                "connect_timeout": connect_timeout,
                "max_attempts": max_attempts,
                "retry_backoff": retry_backoff,
                "verify_tls": verify_tls,
                "user_agent": user_agent,
            }.items()
            if value is not None
        }
        settings = DrugEyeSettings.model_validate({**base_settings.model_dump(), **overrides})
        super().__init__(create_catalog(settings))

    compute_image_name = staticmethod(compute_image_name)
    build_image_url = staticmethod(build_image_url)


__all__ = [
    "BUTTON_FIELDS",
    "DEFAULT_BASE_URL",
    "DEFAULT_USER_AGENT",
    "DrugDetails",
    "DrugEyeClient",
    "DrugEyeError",
    "DrugEyeService",
    "DrugEyeSettings",
    "DrugRecord",
    "ImageInfo",
    "InvalidInputError",
    "MissingViewStateError",
    "SearchButton",
    "UpstreamError",
    "build_image_url",
    "compute_image_name",
    "configure_logging",
]
