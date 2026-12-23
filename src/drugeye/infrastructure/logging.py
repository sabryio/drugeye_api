"""structlog configuration shared by the CLI and library users.

Importing this module has no side effects; call :func:`configure_logging`
once at process start (the demo CLI does this for you).
"""

from __future__ import annotations

import logging
import sys

import structlog


def configure_logging(*, level: str | int = logging.INFO, json: bool = False) -> None:
    """Configure structlog for human-readable console output or JSON lines.

    Args:
        level: Minimum level, either a logging level name (``"INFO"``) or an
            ``int`` such as ``logging.DEBUG``.
        json: Emit one JSON object per line instead of colorized key-value
            output (useful for production log aggregation).
    """
    if isinstance(level, str):
        numeric_level = logging.getLevelNamesMapping().get(level.upper(), logging.INFO)
    else:
        numeric_level = level

    processors: list[structlog.typing.Processor] = [
        structlog.contextvars.merge_contextvars,
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        structlog.processors.StackInfoRenderer(),
        structlog.processors.format_exc_info,
    ]
    if json:
        processors.append(structlog.processors.JSONRenderer(ensure_ascii=False))
    else:
        processors.append(structlog.dev.ConsoleRenderer(colors=sys.stderr.isatty()))

    structlog.configure(
        processors=processors,
        wrapper_class=structlog.make_filtering_bound_logger(numeric_level),
        logger_factory=structlog.PrintLoggerFactory(file=sys.stderr),
        cache_logger_on_first_use=True,
    )
