"""Application use cases for the DrugEye client.

The service validates inputs with pydantic, delegates I/O to the injected
:class:`~drugeye.application.ports.DrugCatalog`, and emits structured
``structlog`` events with durations and result counts.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import cast

import structlog
from structlog.typing import FilteringBoundLogger

from drugeye.application.ports import DrugCatalog
from drugeye.application.queries import parse_drug_name, parse_gname, parse_search_query
from drugeye.domain.errors import DrugEyeError
from drugeye.domain.models import DrugDetails, DrugRecord, ImageInfo, SearchButton

_LOGGER_NAME = "drugeye.service"


def _elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000, 2)


class DrugEyeService:
    """Use-case facade over a :class:`DrugCatalog`.

    Args:
        catalog: Output port implementation (the HTTP adapter in production,
            a fake in tests).
    """

    def __init__(self, catalog: DrugCatalog) -> None:
        """Store the catalog port and create a bound structlog logger."""
        self._catalog = catalog
        self._log = cast(FilteringBoundLogger, structlog.get_logger(_LOGGER_NAME))

    def search(
        self,
        term: str,
        button: str | SearchButton = SearchButton.SEARCH,
    ) -> list[DrugRecord]:
        """Search for drugs by name.

        Args:
            term: Search text (English names return real matches; see README
                for the site's Arabic-term behavior).
            button: Submit button name (``search``, ``ex``, ``g``, ``p``,
                ``ph``, ``help``) or a :class:`SearchButton`.

        Returns:
            Parsed search result records.

        Raises:
            InvalidInputError: If the term or button is invalid.
            DrugEyeError: If the site cannot be reached or parsed.
        """
        query = parse_search_query(term, button)
        log = self._log.bind(term=query.term, button=query.button.value)
        log.info("drugeye.search.started")
        started = time.perf_counter()
        try:
            records = self._catalog.search(query.term, query.button)
        except DrugEyeError as exc:
            log.error("drugeye.search.failed", error=str(exc), duration_ms=_elapsed_ms(started))
            raise
        log.info(
            "drugeye.search.completed",
            result_count=len(records),
            duration_ms=_elapsed_ms(started),
        )
        return records

    def get_details(self, drug_name: str) -> DrugDetails:
        """Fetch the "more" details page for a drug name."""
        name = parse_drug_name(drug_name)
        log = self._log.bind(drug_name=name)
        started = time.perf_counter()
        try:
            details = self._catalog.get_details(name)
        except DrugEyeError as exc:
            log.error("drugeye.details.failed", error=str(exc), duration_ms=_elapsed_ms(started))
            raise
        log.info(
            "drugeye.details.completed",
            is_empty=details.is_empty,
            duration_ms=_elapsed_ms(started),
        )
        return details

    def get_details_for_record(self, record: DrugRecord) -> DrugDetails:
        """Fetch details using a record's ``more_title`` (falling back to its name)."""
        name = record.more_title or record.name
        return self.get_details(name)

    def get_similars(self, gname: str) -> list[DrugRecord]:
        """Fetch drugs sharing the same generic/group (``geno`` page)."""
        return self._gname_records(
            gname,
            kind="geno",
            fetch=self._catalog.get_similars,
            completed_event="drugeye.similars.completed",
            failed_event="drugeye.similars.failed",
        )

    def get_alternatives(self, gname: str) -> list[DrugRecord]:
        """Fetch alternative drugs (``alto`` page)."""
        return self._gname_records(
            gname,
            kind="alto",
            fetch=self._catalog.get_alternatives,
            completed_event="drugeye.alternatives.completed",
            failed_event="drugeye.alternatives.failed",
        )

    def get_image_info(self, gname: str, *, check_exists: bool = False) -> ImageInfo:
        """Return custom image URLs for a numeric ``gname``."""
        code = parse_gname(gname)
        log = self._log.bind(gname=code, check_exists=check_exists)
        started = time.perf_counter()
        try:
            info = self._catalog.get_image_info(code, check_exists=check_exists)
        except DrugEyeError as exc:
            log.error("drugeye.image.failed", error=str(exc), duration_ms=_elapsed_ms(started))
            raise
        log.info(
            "drugeye.image.completed",
            image_name=info.image_name,
            image_url=info.image_url,
            exists=info.exists,
            duration_ms=_elapsed_ms(started),
        )
        return info

    def _gname_records(
        self,
        gname: str,
        *,
        kind: str,
        fetch: Callable[[str], list[DrugRecord]],
        completed_event: str,
        failed_event: str,
    ) -> list[DrugRecord]:
        code = parse_gname(gname)
        log = self._log.bind(gname=code, kind=kind)
        started = time.perf_counter()
        try:
            records = fetch(code)
        except DrugEyeError as exc:
            log.error(failed_event, error=str(exc), duration_ms=_elapsed_ms(started))
            raise
        log.info(
            completed_event,
            result_count=len(records),
            duration_ms=_elapsed_ms(started),
        )
        return records
