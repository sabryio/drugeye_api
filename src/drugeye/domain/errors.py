"""Domain error hierarchy for the DrugEye client."""

from __future__ import annotations


class DrugEyeError(Exception):
    """Base class for every error raised by the DrugEye client."""


class InvalidInputError(DrugEyeError, ValueError):
    """Raised when caller-supplied input fails validation."""


class MissingViewStateError(DrugEyeError):
    """Raised when the search page does not contain ASP.NET ``__VIEWSTATE``."""


class UpstreamError(DrugEyeError):
    """Raised when the DrugEye site cannot be reached or returns an HTTP error."""

    def __init__(
        self,
        message: str,
        *,
        url: str | None = None,
        attempts: int | None = None,
    ) -> None:
        """Create an upstream error with optional request diagnostics."""
        super().__init__(message)
        self.url = url
        self.attempts = attempts
