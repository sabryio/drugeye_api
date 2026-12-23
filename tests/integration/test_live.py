"""Opt-in smoke test against the live DrugEye site.

Enable with ``$env:DRUGEYE_LIVE="1"; uv run pytest -m live``.
"""

from __future__ import annotations

import os

import pytest

from drugeye import DrugEyeService, DrugEyeSettings, configure_logging, create_client

pytestmark = pytest.mark.live


@pytest.mark.skipif(
    os.environ.get("DRUGEYE_LIVE") != "1",
    reason="set DRUGEYE_LIVE=1 to run tests that hit the live DrugEye site",
)
def test_live_search_details_similars_and_alternatives() -> None:
    configure_logging(level="WARNING")
    client: DrugEyeService = create_client(
        DrugEyeSettings(timeout=20.0, max_attempts=6, retry_backoff=0.8)
    )

    results = client.search("paracetamol")
    assert results, "expected at least one live search result"

    first = results[0]
    assert first.price_number is not None
    gname = first.gname
    assert gname is not None
    assert gname.isascii()
    assert gname.isdigit()

    details = client.get_details_for_record(first)
    assert details.name == first.name
    assert details.price_number is not None

    assert client.get_similars(gname)
    assert client.get_alternatives(gname)
