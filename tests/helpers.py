"""Shared test helpers: fixture loading and minimal HTML builders."""

from __future__ import annotations

from pathlib import Path

FIXTURES_DIR = Path(__file__).parent / "fixtures"


def read_fixture(name: str) -> str:
    """Read a captured HTML fixture as UTF-8 text."""
    return (FIXTURES_DIR / name).read_text(encoding="utf-8")


def hidden_page(view_state: str) -> str:
    """Minimal page exposing ASP.NET hidden fields."""
    return (
        "<html><body><form>"
        f'<input type="hidden" name="__VIEWSTATE" value="{view_state}" />'
        '<input type="hidden" name="__VIEWSTATEGENERATOR" value="GEN" />'
        "</form></body></html>"
    )


def results_page(name: str, gname: str = "42") -> str:
    """Minimal results table with one five-row record (including options)."""
    return (
        '<table id="MyTable">'
        f"<tr><td>{name}</td><td>12</td></tr>"
        "<tr><td>GENERIC</td></tr>"
        "<tr><td>analgesic</td></tr>"
        "<tr><td>ACME</td></tr>"
        "<tr><td><table class='opto'><tr>"
        f"<td class='geno' title='{gname}'>similars</td>"
        f"<td class='alto' title='{gname}'>alternatives</td>"
        f"<td class='moro' title='{name}'>more</td>"
        "<td class='imigo' title='HINT'>images</td>"
        "</tr></table></td></tr>"
        "</table>"
    )
