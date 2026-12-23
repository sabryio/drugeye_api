"""Command-line demo for the DrugEye client (console script ``drugeye-demo``)."""

from __future__ import annotations

import sys
from typing import Final

from drugeye import (
    DrugEyeError,
    DrugEyeService,
    DrugEyeSettings,
    DrugRecord,
    configure_logging,
    create_client,
)

ARABIC_TERM: Final = "باراسيتامول"


def _search(client: DrugEyeService, term: str, button: str = "search") -> list[DrugRecord] | None:
    try:
        return client.search(term, button=button)
    except DrugEyeError as exc:
        print(f"Search failed: {exc}", file=sys.stderr)
        return None


def _show_details(client: DrugEyeService, record: DrugRecord) -> None:
    try:
        details = client.get_details_for_record(record)
    except DrugEyeError as exc:
        print(f"\nDetails failed: {exc}", file=sys.stderr)
        return
    print(f"\nDetails for {record.name}:")
    print(
        f"  name={details.name} price={details.price} "
        f"category={details.category} price_number={details.price_number}"
    )
    if details.description:
        print("  description preview:")
        for line in details.description.splitlines()[:8]:
            print(f"    {line}")


def _show_gname(client: DrugEyeService, gname: str) -> None:
    try:
        similars = client.get_similars(gname)
        print(f"\nSimilars (geno) for gname={gname}: {len(similars)} record(s)")
        for record in similars[:3]:
            print(f"  - {record.name} ({record.price})")
    except DrugEyeError as exc:
        print(f"\nSimilars failed: {exc}", file=sys.stderr)
    try:
        alternatives = client.get_alternatives(gname)
        print(f"\nAlternatives (alto) for gname={gname}: {len(alternatives)} record(s)")
        for record in alternatives[:3]:
            print(f"  - {record.name} ({record.price})")
    except DrugEyeError as exc:
        print(f"\nAlternatives failed: {exc}", file=sys.stderr)


def _show_image(client: DrugEyeService, gname: str) -> None:
    try:
        info = client.get_image_info(gname, check_exists=True)
    except DrugEyeError as exc:
        print(f"\nImage info failed: {exc}", file=sys.stderr)
        return
    print(
        f"\nImage for gname={gname}: id={info.image_name} url={info.image_url} "
        f"show_page={info.show_image_url} exists={info.exists}"
    )


def _show_arabic(client: DrugEyeService) -> None:
    # UTF-8 Arabic terms are accepted and echoed back, but the site returns
    # the same 5 unrelated items for every Arabic term tested (see README).
    try:
        arabic = client.search(ARABIC_TERM)
    except DrugEyeError as exc:
        print(f"\nArabic search failed: {exc}", file=sys.stderr)
        return
    names = [record.name for record in arabic[:2]]
    print(
        f"\nArabic search for '{ARABIC_TERM}' returned {len(arabic)} record(s) "
        f"(site does not match Arabic terms): {names}"
    )


def _show_generic_search(client: DrugEyeService) -> None:
    try:
        generics = client.search("paracetamol", button="g")
    except DrugEyeError as exc:
        print(f"\nGeneric search failed: {exc}", file=sys.stderr)
        return
    print(f"\nGeneric search (button='g') for 'paracetamol' returned {len(generics)} record(s)")
    for record in generics[:3]:
        print(f"  - {record.name} ({record.price})")


def _configure_stdio() -> None:
    """Force UTF-8 output so Arabic terms print when stdout is redirected on Windows."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors="replace")


def main() -> int:
    """Run the live demo and return a process exit code."""
    _configure_stdio()
    settings = DrugEyeSettings()
    configure_logging(level=settings.log_level, json=settings.log_json)
    client = create_client(settings)
    print(f"DrugEye client -> {settings.base_url}")

    results = _search(client, "paracetamol")
    if results is None:
        return 1
    print(f"\nFound {len(results)} result(s) for 'paracetamol'")
    if not results:
        print(
            "The site returned no results (it may be throttling or temporarily down).",
            file=sys.stderr,
        )
        return 1

    for index, record in enumerate(results[:5], start=1):
        print(
            f"  [{index}] {record.name}\n"
            f"      price={record.price} generic={record.generic} "
            f"category={record.category} manufacturer={record.manufacturer}\n"
            f"      gname={record.gname} more={record.more_url}"
        )

    top = results[0]
    _show_details(client, top)
    if top.gname:
        _show_gname(client, top.gname)
        _show_image(client, top.gname)
    _show_arabic(client)
    _show_generic_search(client)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
