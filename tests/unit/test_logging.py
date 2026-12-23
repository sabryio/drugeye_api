"""Tests for the structlog configuration helper."""

from __future__ import annotations

import logging
from collections.abc import Iterator

import pytest
import structlog

from drugeye.infrastructure.logging import configure_logging


@pytest.fixture(autouse=True)
def _reset_structlog() -> Iterator[None]:
    yield
    structlog.reset_defaults()


def test_json_renderer_emits_one_object_per_line(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging(level="INFO", json=True)
    structlog.get_logger("drugeye.test").info("drugeye.test.event", answer=42, arabic="باراسيتامول")

    captured = capsys.readouterr()
    assert '"event": "drugeye.test.event"' in captured.err
    assert '"answer": 42' in captured.err
    assert '"level": "info"' in captured.err
    assert "باراسيتامول" in captured.err


def test_console_renderer_respects_level(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging(level="INFO", json=False)
    log = structlog.get_logger("drugeye.test")
    log.debug("drugeye.test.hidden", n=1)
    log.info("drugeye.test.visible", n=2)

    captured = capsys.readouterr()
    assert "drugeye.test.visible" in captured.err
    assert "drugeye.test.hidden" not in captured.err
    assert "n=2" in captured.err


def test_invalid_level_name_falls_back_to_info(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging(level="NOT-A-LEVEL")
    log = structlog.get_logger("drugeye.test")
    log.debug("drugeye.test.hidden")
    log.info("drugeye.test.visible")

    captured = capsys.readouterr()
    assert "drugeye.test.visible" in captured.err
    assert "drugeye.test.hidden" not in captured.err


def test_accepts_numeric_level(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging(level=logging.WARNING)
    log = structlog.get_logger("drugeye.test")
    log.info("drugeye.test.info")
    log.warning("drugeye.test.warning")

    captured = capsys.readouterr()
    assert "drugeye.test.warning" in captured.err
    assert "drugeye.test.info" not in captured.err
