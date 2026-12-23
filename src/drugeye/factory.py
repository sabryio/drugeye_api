"""Composition root: wire settings, parser, transport, gateway, and service."""

from __future__ import annotations

from drugeye.application.service import DrugEyeService
from drugeye.infrastructure.gateway import RequestsDrugCatalog
from drugeye.infrastructure.settings import DrugEyeSettings


def create_catalog(settings: DrugEyeSettings | None = None) -> RequestsDrugCatalog:
    """Build the HTTP catalog adapter from ``settings`` (environment by default)."""
    return RequestsDrugCatalog(settings if settings is not None else DrugEyeSettings())


def create_client(settings: DrugEyeSettings | None = None) -> DrugEyeService:
    """Build a ready-to-use :class:`DrugEyeService` wired to the live site."""
    return DrugEyeService(create_catalog(settings))
