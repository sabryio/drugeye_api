"""Test doubles for the DrugEye ports and HTTP transport."""

from __future__ import annotations

from collections import deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import requests

from drugeye.domain.errors import DrugEyeError
from drugeye.domain.models import DrugDetails, DrugRecord, ImageInfo, SearchButton
from drugeye.infrastructure.http import HttpResponse


@dataclass(slots=True)
class TransportCall:
    """Recorded call made to :class:`FakeTransport`."""

    session: requests.Session
    method: str
    url: str
    params: Mapping[str, str] | None = None
    data: Mapping[str, str] | None = None
    headers: Mapping[str, str] | None = None


class FakeTransport:
    """Scripted in-memory implementation of ``HttpTransport``."""

    def __init__(self, outcomes: Sequence[HttpResponse | Exception] | None = None) -> None:
        """Create a fake with an optional initial queue of outcomes."""
        self.outcomes: deque[HttpResponse | Exception] = deque(outcomes or [])
        self.calls: list[TransportCall] = []
        self.sessions: list[requests.Session] = []
        self.exists_calls: list[str] = []
        self.exists_result = False

    def queue(self, *outcomes: HttpResponse | Exception) -> None:
        """Append scripted responses or exceptions, consumed in order."""
        self.outcomes.extend(outcomes)

    def new_session(self) -> requests.Session:
        """Return a new real ``requests.Session`` and record it."""
        session = requests.Session()
        self.sessions.append(session)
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
        """Record the call and return or raise the next scripted outcome."""
        self.calls.append(
            TransportCall(
                session=session,
                method=method,
                url=url,
                params=params,
                data=dict(data) if data is not None else None,
                headers=dict(headers) if headers is not None else None,
            )
        )
        if not self.outcomes:
            raise AssertionError(f"unexpected {method} {url}: no scripted outcome")
        outcome = self.outcomes.popleft()
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def exists(self, url: str) -> bool:
        """Record a HEAD check and return the configured result."""
        self.exists_calls.append(url)
        return self.exists_result


def make_response(
    text: str,
    *,
    url: str = "http://example.test/page",
    status_code: int = 200,
) -> HttpResponse:
    """Build an :class:`HttpResponse` for scripting a :class:`FakeTransport`."""
    return HttpResponse(text=text, url=url, status_code=status_code)


class FakeCatalog:
    """In-memory ``DrugCatalog`` recording calls and returning canned results."""

    def __init__(self) -> None:
        """Create an empty fake with no configured failures."""
        self.search_calls: list[tuple[str, SearchButton]] = []
        self.details_calls: list[str] = []
        self.similars_calls: list[str] = []
        self.alternatives_calls: list[str] = []
        self.image_calls: list[tuple[str, bool]] = []
        self.search_result: list[DrugRecord] = []
        self.details_result = DrugDetails(
            source_url="http://example.test/apiforus/gi.aspx",
            raw_html_length=0,
        )
        self.similars_result: list[DrugRecord] = []
        self.alternatives_result: list[DrugRecord] = []
        self.image_result = ImageInfo(
            gname="6307",
            image_name="728139897",
            image_url="http://example.test/drugeye_custom_images/728139897.jpg",
            show_image_url="http://example.test/show-image.aspx?gname=728139897",
        )
        self.error: DrugEyeError | None = None
        self.fail_on: str | None = None

    def _raise_if_configured(self, method: str) -> None:
        if self.error is not None and (self.fail_on is None or self.fail_on == method):
            raise self.error

    def search(self, term: str, button: SearchButton) -> list[DrugRecord]:
        """Record a search call and return canned records."""
        self.search_calls.append((term, button))
        self._raise_if_configured("search")
        return self.search_result

    def get_details(self, drug_name: str) -> DrugDetails:
        """Record a details call and return canned details."""
        self.details_calls.append(drug_name)
        self._raise_if_configured("details")
        return self.details_result

    def get_similars(self, gname: str) -> list[DrugRecord]:
        """Record a similars call and return canned records."""
        self.similars_calls.append(gname)
        self._raise_if_configured("similars")
        return self.similars_result

    def get_alternatives(self, gname: str) -> list[DrugRecord]:
        """Record an alternatives call and return canned records."""
        self.alternatives_calls.append(gname)
        self._raise_if_configured("alternatives")
        return self.alternatives_result

    def get_image_info(self, gname: str, *, check_exists: bool = False) -> ImageInfo:
        """Record an image-info call and return canned image info."""
        self.image_calls.append((gname, check_exists))
        self._raise_if_configured("image")
        return self.image_result
