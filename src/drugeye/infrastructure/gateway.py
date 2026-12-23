"""``requests`` + BeautifulSoup adapter implementing the DrugCatalog port."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Final, cast

import structlog
from structlog.typing import FilteringBoundLogger

from drugeye.domain.errors import DrugEyeError, MissingViewStateError
from drugeye.domain.models import DrugDetails, DrugRecord, ImageInfo, SearchButton
from drugeye.domain.urls import (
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
from drugeye.infrastructure.http import HttpTransport, RequestsTransport
from drugeye.infrastructure.parser import DrugEyeHtmlParser
from drugeye.infrastructure.settings import DrugEyeSettings

#: Posted form field name/value for each search button, as observed in the markup.
BUTTON_FIELDS: Final[dict[SearchButton, tuple[str, str]]] = {
    SearchButton.SEARCH: ("b1", "search"),
    SearchButton.EX: ("BtnSearchEx", "Ex"),
    SearchButton.G: ("BG", "G"),
    SearchButton.P: ("BP", "P"),
    SearchButton.PH: ("Button1", "PH"),
    SearchButton.HELP: ("BtnHelp", "H"),
}


class RequestsDrugCatalog:
    """HTTP adapter for the DrugEye ASP.NET site.

    The adapter keeps the ASP.NET session cookies and hidden form fields for
    :meth:`search`; ``gname`` pages are fetched with a fresh session because
    the site returns an empty table on repeated ``gname`` requests within one
    session. Instances are not thread-safe.

    Args:
        settings: Validated runtime settings.
        transport: Optional transport override (tests use a fake).
        parser: Optional parser override.
        sleep: Injectable sleep used between ``gname`` page attempts.
    """

    _GNAME_ATTEMPTS = 2
    _GNAME_RETRY_DELAY = 0.7

    def __init__(
        self,
        settings: DrugEyeSettings,
        *,
        transport: HttpTransport | None = None,
        parser: DrugEyeHtmlParser | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        """Wire the adapter to a transport, a parser, and settings."""
        self._settings = settings
        self._base_url = normalize_base_url(settings.base_url)
        self._transport: HttpTransport = (
            transport if transport is not None else RequestsTransport(settings)
        )
        self._parser = parser if parser is not None else DrugEyeHtmlParser()
        self._sleep = sleep
        self._session = self._transport.new_session()
        self._hidden_fields: dict[str, str] = {}
        self._log = cast(FilteringBoundLogger, structlog.get_logger("drugeye.catalog"))

    @property
    def base_url(self) -> str:
        """Normalized base URL of the Android search application."""
        return self._base_url

    def _ensure_session(self, *, force: bool = False) -> None:
        """GET the search page to capture cookies and ASP.NET hidden fields."""
        if self._hidden_fields and not force:
            return
        page = search_page_url(self._base_url)
        response = self._transport.request(self._session, "GET", page)
        hidden = self._parser.parse_hidden_fields(response.text)
        if "__VIEWSTATE" not in hidden:
            raise MissingViewStateError(f"GET {page} did not contain __VIEWSTATE")
        self._hidden_fields = hidden
        self._log.debug("drugeye.session.established", field_count=len(hidden))

    def search(self, term: str, button: SearchButton) -> list[DrugRecord]:
        """POST a search form and parse the result table."""
        field_name, field_value = BUTTON_FIELDS[button]
        self._ensure_session()
        payload = dict(self._hidden_fields)
        payload["ttt"] = term
        payload.setdefault("TttHelper", "drug eye welcome you")
        payload[field_name] = field_value

        page = search_page_url(self._base_url)
        response = self._transport.request(
            self._session,
            "POST",
            page,
            data=payload,
            headers={"Referer": page, "Origin": origin_of(self._base_url)},
        )
        refreshed = self._parser.parse_hidden_fields(response.text)
        if "__VIEWSTATE" in refreshed:
            self._hidden_fields = refreshed
        return self._parser.search_results(response.text, self._base_url)

    def get_details(self, drug_name: str) -> DrugDetails:
        """GET ``apiforus/gi.aspx?passed=<drug_name>`` and parse it."""
        url = details_url(self._base_url, drug_name)
        response = self._transport.request(
            self._session,
            "GET",
            url,
            headers={"Referer": search_page_url(self._base_url)},
        )
        return self._parser.details(response.text, response.url or url)

    def get_similars(self, gname: str) -> list[DrugRecord]:
        """Fetch similar drugs from the ``geno`` page."""
        return self._fetch_gname_page(gname, "geno")

    def get_alternatives(self, gname: str) -> list[DrugRecord]:
        """Fetch alternative drugs from the ``alto`` page."""
        return self._fetch_gname_page(gname, "alto")

    def _fetch_gname_page(self, gname: str, kind: GnameKind) -> list[DrugRecord]:
        url = gname_url(self._base_url, gname, kind)
        log = self._log.bind(gname=gname, kind=kind)
        last_records: list[DrugRecord] = []

        for attempt in range(1, self._GNAME_ATTEMPTS + 1):
            session = self._transport.new_session()
            try:
                response = self._transport.request(
                    session,
                    "GET",
                    url,
                    headers={"Referer": search_page_url(self._base_url)},
                )
            finally:
                session.close()
            last_records = self._parser.search_results(response.text, self._base_url)
            if last_records:
                return last_records
            will_retry = attempt < self._GNAME_ATTEMPTS
            log.info(
                "drugeye.gname.empty_table",
                attempt=attempt,
                max_attempts=self._GNAME_ATTEMPTS,
                will_retry=will_retry,
            )
            if will_retry:
                self._sleep(self._GNAME_RETRY_DELAY * attempt)
        return last_records

    def get_image_info(self, gname: str, *, check_exists: bool = False) -> ImageInfo:
        """Build image URLs, read the show-image page, and optionally HEAD the image."""
        image_name = compute_image_name(gname)
        image_url = build_image_url(gname, self._base_url)
        show_url = show_image_url(self._base_url, image_name)
        rendered_src: str | None = None
        try:
            response = self._transport.request(
                self._session,
                "GET",
                show_url,
                headers={"Referer": search_page_url(self._base_url)},
            )
        except DrugEyeError as exc:
            self._log.warning("drugeye.image.show_page_failed", gname=gname, error=str(exc))
        else:
            rendered_src = self._parser.image_src(response.text, response.url or show_url)
        exists = self._transport.exists(image_url) if check_exists else None
        return ImageInfo(
            gname=gname,
            image_name=image_name,
            image_url=image_url,
            show_image_url=show_url,
            rendered_src=rendered_src,
            exists=exists,
        )
