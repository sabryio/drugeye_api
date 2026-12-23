"""Demonstrate the DrugEye client against the live site.

Run with uv:
    uv run example_usage.py
"""

from __future__ import annotations

from api_client import DrugEyeClient, DrugEyeError


def main() -> int:
    client = DrugEyeClient()
    print(f"DrugEye client -> {client.base_url}")

    # 1. Search (default "search" button). English names work; see README for Arabic.
    try:
        results = client.search("paracetamol")
    except DrugEyeError as exc:
        print(f"Search failed: {exc}")
        return 1

    print(f"\nFound {len(results)} result(s) for 'paracetamol'")
    for i, record in enumerate(results[:5], 1):
        print(
            f"  [{i}] {record.name}\n"
            f"      price={record.price} generic={record.generic} "
            f"category={record.category} manufacturer={record.manufacturer}\n"
            f"      gname={record.gname} more={record.more_url}"
        )
    if not results:
        print("The site returned no results (it may be throttling or temporarily down).")
        return 1

    top = results[0]

    # 2. "More" details from apiforus/gi.aspx?passed=<name>
    try:
        details = client.get_details_for_record(top)
        print(f"\nDetails for {top.name}:")
        print(f"  name={details.name} price={details.price} category={details.category}")
        if details.description:
            print("  description preview:")
            for line in details.description.splitlines()[:8]:
                print(f"    {line}")
    except DrugEyeError as exc:
        print(f"\nDetails failed: {exc}")

    # 3. Similar drugs (geno) and alternatives (alto) by numeric gname.
    if top.gname:
        try:
            similars = client.get_similars(top.gname)
            print(f"\nSimilars (geno) for gname={top.gname}: {len(similars)} record(s)")
            for record in similars[:3]:
                print(f"  - {record.name} ({record.price})")
        except DrugEyeError as exc:
            print(f"\nSimilars failed: {exc}")

        try:
            alternatives = client.get_alternatives(top.gname)
            print(f"\nAlternatives (alto) for gname={top.gname}: {len(alternatives)} record(s)")
            for record in alternatives[:3]:
                print(f"  - {record.name} ({record.price})")
        except DrugEyeError as exc:
            print(f"\nAlternatives failed: {exc}")

    # 4. Arabic terms round-trip as UTF-8, but the site does not match them
    #    (it returns the same 5 unrelated items for every Arabic term tested).
    try:
        arabic = client.search("باراسيتامول")
        print(f"\nArabic search for 'باراسيتامول' returned {len(arabic)} record(s) "
              f"(site does not match Arabic terms): {[r.name for r in arabic[:2]]}")
    except DrugEyeError as exc:
        print(f"\nArabic search failed: {exc}")

    # 5. Generic-name search (button "g") returns up to 100 records.
    try:
        generics = client.search("paracetamol", button="g")
        print(f"\nGeneric search (button='g') for 'paracetamol' returned {len(generics)} record(s)")
        for record in generics[:3]:
            print(f"  - {record.name} ({record.price})")
    except DrugEyeError as exc:
        print(f"\nGeneric search failed: {exc}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
