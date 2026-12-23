"""BeautifulSoup-based parser for the DrugEye ASP.NET pages."""

from __future__ import annotations

import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from bs4.element import Tag

from drugeye.domain.models import DrugDetails, DrugRecord
from drugeye.domain.urls import (
    build_image_url,
    compute_image_name,
    details_url,
    gname_url,
    show_image_url,
)

_WHITESPACE_RE = re.compile(r"\s+")


def _normalize_whitespace(text: str) -> str:
    return _WHITESPACE_RE.sub(" ", text.replace("\xa0", " ")).strip()


def _clean_cell(cell: Tag) -> str:
    return _normalize_whitespace(cell.get_text())


def _clean_text(cell: Tag) -> str:
    """Convert a cell to readable text while preserving intentional line breaks."""
    for br in cell.find_all("br"):
        br.replace_with("\n")
    raw = cell.get_text().replace("\xa0", " ")
    lines: list[str] = []
    for raw_line in raw.splitlines():
        line = _WHITESPACE_RE.sub(" ", raw_line).strip()
        if line == "" and (not lines or lines[-1] == ""):
            continue
        lines.append(line)
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines).strip()


def _extract_title(scope: Tag, css_class: str) -> str | None:
    cell = scope.find("td", class_=css_class)
    if not isinstance(cell, Tag):
        return None
    title = cell.get("title")
    if isinstance(title, str):
        stripped = title.strip()
        if stripped:
            return stripped
    return None


class DrugEyeHtmlParser:
    """Stateless parser turning DrugEye pages into domain models."""

    def parse_hidden_fields(self, html: str) -> dict[str, str]:
        """Return every ``<input type="hidden" name=... value=...>`` pair."""
        soup = BeautifulSoup(html, "html.parser")
        fields: dict[str, str] = {}
        for tag in soup.find_all("input"):
            input_type = tag.get("type")
            name = tag.get("name")
            if not isinstance(input_type, str) or input_type.strip().lower() != "hidden":
                continue
            if not isinstance(name, str) or not name:
                continue
            value = tag.get("value", "")
            fields[name] = value if isinstance(value, str) else ""
        return fields

    def search_results(self, html: str, base_url: str) -> list[DrugRecord]:
        """Parse a ``<table id="MyTable">`` results table into records."""
        soup = BeautifulSoup(html, "html.parser")
        table = soup.find("table", id="MyTable")
        if not isinstance(table, Tag):
            return []

        records: list[DrugRecord] = []
        name: str | None = None
        price: str | None = None
        detail_rows: list[str] = []

        for row in table.find_all("tr", recursive=False):
            cells = row.find_all("td", recursive=False)
            if not cells:
                continue
            if len(cells) >= 2:
                cell_name = _clean_cell(cells[0])
                cell_price = _clean_cell(cells[1])
                if not cell_name:
                    continue
                if name is not None:
                    records.append(
                        self._build_record(
                            name=name,
                            price=price,
                            detail_rows=detail_rows,
                            options=None,
                            base_url=base_url,
                        )
                    )
                name = cell_name
                price = cell_price or None
                detail_rows = []
                continue
            if name is None:
                continue
            cell = cells[0]
            options = cell.find("table", class_="opto")
            if isinstance(options, Tag):
                records.append(
                    self._build_record(
                        name=name,
                        price=price,
                        detail_rows=detail_rows,
                        options=options,
                        base_url=base_url,
                    )
                )
                name = None
                price = None
                detail_rows = []
            else:
                text = _clean_cell(cell)
                if text:
                    detail_rows.append(text)

        if name is not None:
            records.append(
                self._build_record(
                    name=name,
                    price=price,
                    detail_rows=detail_rows,
                    options=None,
                    base_url=base_url,
                )
            )
        return records

    @staticmethod
    def _build_record(
        *,
        name: str,
        price: str | None,
        detail_rows: list[str],
        options: Tag | None,
        base_url: str,
    ) -> DrugRecord:
        generic = detail_rows[0] if detail_rows and detail_rows[0] else None
        category = detail_rows[1] if len(detail_rows) >= 2 and detail_rows[1] else None
        manufacturer = detail_rows[2] if len(detail_rows) >= 3 and detail_rows[2] else None

        gname: str | None = None
        more_title: str | None = None
        image_hint: str | None = None
        if options is not None:
            gname = _extract_title(options, "geno") or _extract_title(options, "alto")
            more_title = _extract_title(options, "moro")
            image_hint = _extract_title(options, "imigo")

        more_url = details_url(base_url, more_title) if more_title else None
        similars_url: str | None = None
        alternatives_url: str | None = None
        image_url: str | None = None
        rendered_show_url: str | None = None
        if gname is not None and gname.isascii() and gname.isdigit():
            similars_url = gname_url(base_url, gname, "geno")
            alternatives_url = gname_url(base_url, gname, "alto")
            image_url = build_image_url(gname, base_url)
            rendered_show_url = show_image_url(base_url, compute_image_name(gname))

        return DrugRecord(
            name=name,
            price=price,
            generic=generic,
            category=category,
            manufacturer=manufacturer,
            gname=gname,
            more_title=more_title,
            image_hint=image_hint,
            more_url=more_url,
            similars_url=similars_url,
            alternatives_url=alternatives_url,
            image_url=image_url,
            show_image_url=rendered_show_url,
        )

    def details(self, html: str, source_url: str) -> DrugDetails:
        """Parse the ``apiforus/gi.aspx`` details page."""
        soup = BeautifulSoup(html, "html.parser")
        table = soup.find("table", id="MyTable")
        name: str | None = None
        price: str | None = None
        values: list[str] = []

        if isinstance(table, Tag):
            for row in table.find_all("tr", recursive=False):
                cells = row.find_all("td", recursive=False)
                if len(cells) >= 2 and name is None and not values:
                    name = _clean_cell(cells[0]) or None
                    price = _clean_cell(cells[1]) or None
                elif len(cells) == 1:
                    text = _clean_text(cells[0])
                    if text:
                        values.append(text)

        category: str | None = None
        if values and len(values[-1]) < 80 and "\n" not in values[-1]:
            category = values.pop()
        description = "\n\n".join(values).strip() or None

        return DrugDetails(
            name=name,
            price=price,
            description=description,
            category=category,
            source_url=source_url,
            raw_html_length=len(html),
        )

    def image_src(self, html: str, page_url: str) -> str | None:
        """Return the absolute ``src`` of the first ``<img>`` on a page."""
        soup = BeautifulSoup(html, "html.parser")
        image = soup.find("img")
        if not isinstance(image, Tag):
            return None
        src = image.get("src")
        if not isinstance(src, str) or not src.strip():
            return None
        return urljoin(page_url, src.strip())
