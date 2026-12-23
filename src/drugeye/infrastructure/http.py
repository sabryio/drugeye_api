"""HTTP transport with retries for the unreliable DrugEye host."""

from __future__ import annotations

import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Protocol, cast, runtime_checkable

import requests
import structlog
import urllib3
from structlog.typing import FilteringBoundLogger

from drugeye.domain.errors import UpstreamError
from drugeye.infrastructure.settings import DrugEyeSettings

_LATIN_ENCODINGS = frozenset({"iso-8859-1", "windows-1252"})


@dataclass(frozen=True, slots=True)
class HttpResponse:
    """Decoded response returned by the transport."""

    text: str
    url: str
    status_code: int


@runtime_checkable
class HttpTransport(Protocol):
    """Transport port used by the gateway (implemented by test fakes too)."""

    def new_session(self) -> requests.Session:
        """Create a fresh HTTP session with cookies and default headers."""
        ...

    def request(
        self,
        session: requests.Session,
        method: str,
        url: str,
        *,
        params: Mapping[str, str] | None = None,
        data: Mapping[str, str] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> HttpResponse:
        """Send a request with retries and return the decoded response."""
        ...

    def exists(self, url: str) -> bool:
        """Return whether ``HEAD url`` succeeds (used for optional image checks)."""
        ...


class RequestsTransport:
    """``requests`` implementation of :class:`HttpTransport`.

    Retries transient connection/read/HTTP errors with linear backoff. It
    deliberately sends ``Accept: */*`` rather than a browser Accept header:
    the DrugEye host intermittently hangs on browser-style Accept headers.
    """

    def __init__(
        self,
        settings: DrugEyeSettings,
        *,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        """Configure timeouts, retries, TLS verification, and session headers."""
        self._settings = settings
        self._sleep = sleep
        self._timeout = (min(settings.connect_timeout, settings.timeout), settings.timeout)
        self._log = cast(FilteringBoundLogger, structlog.get_logger("drugeye.http"))
        if not settings.verify_tls:
            urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
        self._session_headers = {
            "User-Agent": settings.user_agent,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
        }

    def new_session(self) -> requests.Session:
        """Create a session with TLS verification and default headers applied."""
        session = requests.Session()
        session.verify = self._settings.verify_tls
        session.headers.update(self._session_headers)
        return session

    def request(
        self,
        session: requests.Session,
        method: str,
        url: str,
        *,
        params: Mapping[str, str] | None = None,
        data: Mapping[str, str] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> HttpResponse:
        """Send a request with retries; raise :class:`UpstreamError` when exhausted."""
        attempts = self._settings.max_attempts
        log = self._log.bind(method=method, url=url)
        last_exc: requests.RequestException | None = None

        for attempt in range(1, attempts + 1):
            try:
                response = session.request(
                    method,
                    url,
                    params=params,
                    data=data,
                    headers=dict(headers) if headers is not None else None,
                    timeout=self._timeout,
                )
                response.raise_for_status()
            except requests.RequestException as exc:
                last_exc = exc
                if attempt < attempts:
                    delay = self._settings.retry_backoff * attempt
                    log.warning(
                        "drugeye.http.retry",
                        attempt=attempt,
                        max_attempts=attempts,
                        delay_seconds=round(delay, 2),
                        error=str(exc),
                    )
                    self._sleep(delay)
                continue

            if not response.encoding or response.encoding.lower() in _LATIN_ENCODINGS:
                response.encoding = "utf-8"
            return HttpResponse(
                text=response.text,
                url=response.url,
                status_code=response.status_code,
            )

        log.error("drugeye.http.failed", attempts=attempts, error=str(last_exc))
        raise UpstreamError(
            f"{method} {url} failed after {attempts} attempts: {last_exc}",
            url=url,
            attempts=attempts,
        ) from last_exc

    def exists(self, url: str) -> bool:
        """Return ``True`` only when a HEAD request returns HTTP 200."""
        session = self.new_session()
        try:
            response = session.head(url, timeout=self._timeout, allow_redirects=True)
        except requests.RequestException as exc:
            self._log.warning("drugeye.http.head_failed", url=url, error=str(exc))
            return False
        else:
            return response.status_code == 200
        finally:
            session.close()
