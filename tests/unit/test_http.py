"""Tests for the retrying requests transport."""

from __future__ import annotations

import pytest
import requests
from structlog.testing import capture_logs

from drugeye.domain.errors import UpstreamError
from drugeye.infrastructure.http import RequestsTransport
from drugeye.infrastructure.settings import DrugEyeSettings


def _response(
    text: str,
    *,
    status_code: int = 200,
    encoding: str = "ISO-8859-1",
    url: str = "http://example.test/page",
) -> requests.Response:
    response = requests.Response()
    response.status_code = status_code
    response._content = text.encode("utf-8")
    response.encoding = encoding
    response.url = url
    return response


def _install_request(
    monkeypatch: pytest.MonkeyPatch,
    outcomes: list[requests.Response | Exception],
) -> list[dict[str, object]]:
    calls: list[dict[str, object]] = []

    def fake_request(
        session: requests.Session,
        method: str,
        url: str,
        **kwargs: object,
    ) -> requests.Response:
        calls.append({"session": session, "method": method, "url": url, **kwargs})
        outcome = outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(requests.Session, "request", fake_request)
    return calls


def test_session_headers_and_tls_settings() -> None:
    settings = DrugEyeSettings(verify_tls=False, user_agent="test-agent/1.0")
    transport = RequestsTransport(settings)
    session = transport.new_session()

    assert session.verify is False
    assert session.headers["User-Agent"] == "test-agent/1.0"
    assert session.headers["Accept"] == "*/*"
    accept_language = session.headers["Accept-Language"]
    assert isinstance(accept_language, str)
    assert accept_language.startswith("en-US")


def test_retries_transient_errors_then_decodes_utf8(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    outcomes: list[requests.Response | Exception] = [
        requests.ConnectionError("boom"),
        requests.Timeout("slow"),
        _response("باراسيتامول", url="http://example.test/final"),
    ]
    calls = _install_request(monkeypatch, outcomes)
    sleeps: list[float] = []
    settings = DrugEyeSettings(max_attempts=4, retry_backoff=0.5)
    transport = RequestsTransport(settings, sleep=sleeps.append)
    session = transport.new_session()

    with capture_logs() as logs:
        result = transport.request(session, "GET", "http://example.test/page")

    assert result.text == "باراسيتامول"
    assert result.url == "http://example.test/final"
    assert result.status_code == 200
    assert len(calls) == 3
    assert calls[0]["timeout"] == (8.0, 20.0)
    assert calls[0]["method"] == "GET"
    assert sleeps == [0.5, 1.0]

    retry_events = [entry for entry in logs if entry["event"] == "drugeye.http.retry"]
    assert [entry["attempt"] for entry in retry_events] == [1, 2]
    assert retry_events[0]["max_attempts"] == 4
    assert retry_events[0]["log_level"] == "warning"


def test_exhausted_retries_raise_upstream_error(monkeypatch: pytest.MonkeyPatch) -> None:
    outcomes: list[requests.Response | Exception] = [
        requests.ConnectionError("first"),
        requests.ConnectionError("second"),
    ]
    calls = _install_request(monkeypatch, outcomes)
    sleeps: list[float] = []
    settings = DrugEyeSettings(max_attempts=2, retry_backoff=0.25)
    transport = RequestsTransport(settings, sleep=sleeps.append)

    with capture_logs() as logs, pytest.raises(UpstreamError) as exc_info:
        transport.request(transport.new_session(), "GET", "http://example.test/down")

    assert len(calls) == 2
    assert sleeps == [0.25]
    error = exc_info.value
    assert error.url == "http://example.test/down"
    assert error.attempts == 2
    assert "failed after 2 attempts" in str(error)
    assert isinstance(error.__cause__, requests.ConnectionError)
    events = {entry["event"] for entry in logs}
    assert "drugeye.http.retry" in events
    assert "drugeye.http.failed" in events


def test_http_error_status_is_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    outcomes: list[requests.Response | Exception] = [
        _response("service unavailable", status_code=503),
        _response("ok", encoding="utf-8"),
    ]
    calls = _install_request(monkeypatch, outcomes)
    settings = DrugEyeSettings(max_attempts=2, retry_backoff=0.0)
    transport = RequestsTransport(settings, sleep=lambda _delay: None)

    with capture_logs():
        result = transport.request(transport.new_session(), "GET", "http://example.test/flaky")

    assert len(calls) == 2
    assert result.text == "ok"


def test_exists_uses_head_and_maps_status(monkeypatch: pytest.MonkeyPatch) -> None:
    statuses = [200, 404]
    head_calls: list[dict[str, object]] = []

    def fake_head(
        session: requests.Session,
        url: str,
        **kwargs: object,
    ) -> requests.Response:
        head_calls.append({"url": url, **kwargs})
        return _response("", status_code=statuses.pop(0))

    monkeypatch.setattr(requests.Session, "head", fake_head)
    transport = RequestsTransport(DrugEyeSettings())

    assert transport.exists("http://example.test/image.jpg") is True
    assert transport.exists("http://example.test/missing.jpg") is False
    assert [call["url"] for call in head_calls] == [
        "http://example.test/image.jpg",
        "http://example.test/missing.jpg",
    ]
    assert head_calls[0]["allow_redirects"] is True
    assert head_calls[0]["timeout"] == (8.0, 20.0)


def test_exists_returns_false_on_connection_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_head(session: requests.Session, url: str, **kwargs: object) -> requests.Response:
        raise requests.ConnectionError("no route")

    monkeypatch.setattr(requests.Session, "head", fake_head)
    transport = RequestsTransport(DrugEyeSettings())

    with capture_logs() as logs:
        assert transport.exists("http://example.test/image.jpg") is False
    assert logs[0]["event"] == "drugeye.http.head_failed"
    assert logs[0]["url"] == "http://example.test/image.jpg"
