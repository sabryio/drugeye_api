"""Live demo entry point.

Run with uv from the repository root::

    uv run example_usage.py
    uv run drugeye-demo

The demo implementation lives in :mod:`drugeye.cli`; for library usage see the
README or the docstring of :mod:`drugeye`.
"""

from __future__ import annotations

from drugeye.cli import main

if __name__ == "__main__":
    raise SystemExit(main())
