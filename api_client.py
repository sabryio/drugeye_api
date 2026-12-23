"""DrugEye (drugeye.pharorg.com) API client.

Reverse-engineered from the ASP.NET WebForms search application at:
    http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx

The client reproduces the browser's form postbacks (including the hidden
``__VIEWSTATE`` / ``__VIEWSTATEGENERATOR`` / ``__EVENTVALIDATION`` fields) and
parses the HTML responses into typed records.

Discovered with reverse-api-engineer (run 5a213a9b0b51, OpenCode 2 backend),
then verified and hardened against the live site.
"""

from __future__ import annotations

import os
import re
import time
from dataclasses import asdict, dataclass
from html import unescape
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urljoin, urlparse

import requests

DEFAULT_BASE_URL = "http://www.drugeye.pharorg.com/drugeyeapp/android-search"
DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

# Attribute regex handling double-quoted, single-quoted and unquoted values.
_ATTR_RE = re.compile(
    r"""([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))"""
)


def load_dotenv(path: Optional[Path] = None) -> None:
    """Load ``KEY=VALUE`` pairs from a .env file into ``os.environ``.

    Existing environment variables are never overwritten.
    """
    env_path = path or Path(__file__).with_name(".env")
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()


class DrugEyeError(RuntimeError):
    """Raised when the DrugEye site cannot be reached or returns an error."""


# ---------------------------------------------------------------------------
# Data models
# ---------------------------------------------------------------------------


@dataclass
class DrugRecord:
    """A single drug row from a search results (or similars/alternatives) table."""

    name: str
    price: Optional[str] = None
    generic: Optional[str] = None
    category: Optional[str] = None
    manufacturer: Optional[str] = None
    gname: Optional[str] = None  # numeric id used by the geno/alto/image endpoints
    more_title: Optional[str] = None  # title passed to gi.aspx?passed=
    image_hint: Optional[str] = None  # short name used by the page's image search
    more_url: Optional[str] = None
    similars_url: Optional[str] = None
    alternatives_url: Optional[str] = None
    image_url: Optional[str] = None
    show_image_url: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    @property
    def price_number(self) -> Optional[float]:
        """Numeric part of ``price`` (e.g. ``'27L.E'`` -> ``27.0``)."""
        if not self.price:
            return None
        match = re.search(r"\d+(?:\.\d+)?", self.price)
        return float(match.group(0)) if match else None


@dataclass
class DrugDetails:
    """Fields from the ``apiforus/gi.aspx?passed=<drug name>`` details page."""

    name: Optional[str]
    price: Optional[str]
    description: Optional[str]
    category: Optional[str]
    source_url: str
    raw_html_length: int

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    @property
    def is_empty(self) -> bool:
        return not any((self.name, self.price, self.description, self.category))

    @property
    def price_number(self) -> Optional[float]:
        if not self.price:
            return None
        match = re.search(r"\d+(?:\.\d+)?", self.price)
        return float(match.group(0)) if match else None


@dataclass
class ImageInfo:
    """The image page that shows a drug's custom image (if it exists)."""

    gname: str
    image_name: str
    image_url: str
    show_image_url: str
    rendered_src: Optional[str] = None
    exists: Optional[bool] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


# ---------------------------------------------------------------------------
# Client
# ---------------------------------------------------------------------------


class DrugEyeClient:
    """Client for the DrugEye ASP.NET WebForms search application.

    Every POST needs the hidden fields returned by the previous GET, so the
    client keeps them in memory and refreshes them after each response.
    """

    SEARCH_PAGE = "drugeye-android-live-go.aspx"
    DETAILS_PAGE = "apiforus/gi.aspx"
    SHOW_IMAGE_PAGE = "drugeye-show-image.aspx"

    # Button name -> posted value, as observed in the page markup.
    BUTTONS: Dict[str, tuple[str, str]] = {
        "search": ("b1", "search"),      # general name search
        "ex": ("BtnSearchEx", "Ex"),     # "Ex" search variant
        "g": ("BG", "G"),                # generic search (e.g. "paracetamol")
        "p": ("BP", "P"),                # "P" search variant
        "ph": ("Button1", "PH"),         # "PH" search variant
        "help": ("BtnHelp", "H"),        # help
    }

    def __init__(
        self,
        base_url: Optional[str] = None,
        *,
        timeout: Optional[float] = None,
        connect_timeout: float = 8.0,
        max_attempts: int = 6,
        retry_backoff: float = 0.8,
        verify_tls: Optional[bool] = None,
        user_agent: Optional[str] = None,
    ) -> None:
        self.base_url = (
            base_url
            or os.environ.get("DRUGEYE_BASE_URL", "").strip()
            or DEFAULT_BASE_URL
        ).rstrip("/")
        if timeout is None:
            try:
                timeout = float(os.environ.get("DRUGEYE_TIMEOUT", "20") or 20)
            except ValueError:
                timeout = 20.0
        self.timeout = (min(connect_timeout, timeout), timeout)
        self.max_attempts = max(1, int(max_attempts))
        self.retry_backoff = retry_backoff
        if verify_tls is None:
            verify_tls = os.environ.get("DRUGEYE_VERIFY_TLS", "1").strip().lower() not in {
                "0",
                "false",
                "no",
                "off",
            }
        self.verify_tls = verify_tls
        if not verify_tls:
            import urllib3

            urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

        self.user_agent = (
            user_agent
            or os.environ.get("DRUGEYE_USER_AGENT", "").strip()
            or DEFAULT_USER_AGENT
        )
        self.session = self._new_session()
        self._hidden_fields: Dict[str, str] = {}

    # ---- HTTP helpers ------------------------------------------------------

    def _new_session(self) -> requests.Session:
        session = requests.Session()
        session.verify = self.verify_tls
        session.headers.update(
            {
                "User-Agent": self.user_agent,
                # Do not send a browser-style "Accept: text/html,..." header here:
                # the site intermittently hangs (read timeout) on requests with that
                # header while answering immediately with requests' default "*/*".
                "Accept": "*/*",
                "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
            }
        )
        return session

    def _request(
        self,
        method: str,
        url: str,
        *,
        session: Optional[requests.Session] = None,
        **kwargs: Any,
    ) -> requests.Response:
        """Send a request with retries; the live site intermittently drops connections."""
        session = session or self.session
        kwargs.setdefault("timeout", self.timeout)
        last_exc: Optional[Exception] = None
        for attempt in range(1, self.max_attempts + 1):
            try:
                resp = session.request(method, url, **kwargs)
                resp.raise_for_status()
                # The site serves UTF-8; requests sometimes guesses Latin-1.
                if not resp.encoding or resp.encoding.lower() in {
                    "iso-8859-1",
                    "windows-1252",
                }:
                    resp.encoding = "utf-8"
                return resp
            except requests.RequestException as exc:
                last_exc = exc
                if attempt < self.max_attempts:
                    time.sleep(self.retry_backoff * attempt)
        raise DrugEyeError(
            f"{method} {url} failed after {self.max_attempts} attempts: {last_exc}"
        ) from last_exc

    def _search_page_url(self) -> str:
        return f"{self.base_url}/{self.SEARCH_PAGE}"

    def _details_page_url(self) -> str:
        return f"{self.base_url}/{self.DETAILS_PAGE}"

    def _origin(self) -> str:
        parsed = urlparse(self.base_url)
        return f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme else "http://www.drugeye.pharorg.com"

    # ---- ASP.NET state -----------------------------------------------------

    @staticmethod
    def _extract_hidden_fields(html: str) -> Dict[str, str]:
        """Return all ``<input type="hidden">`` name/value pairs from a page."""
        fields: Dict[str, str] = {}
        for tag in re.findall(r"<input\b[^>]*>", html, re.I):
            attrs: Dict[str, str] = {}
            for match in _ATTR_RE.finditer(tag):
                value = next(
                    (g for g in match.groups()[1:] if g is not None), ""
                )
                attrs[match.group(1).lower()] = unescape(value)
            if attrs.get("type", "").lower() == "hidden" and attrs.get("name"):
                fields[attrs["name"]] = attrs.get("value", "")
        return fields

    def ensure_session(self, force: bool = False) -> None:
        """GET the search page to establish cookies and capture hidden fields."""
        if self._hidden_fields and not force:
            return
        resp = self._request("GET", self._search_page_url())
        self._hidden_fields = self._extract_hidden_fields(resp.text)
        if "__VIEWSTATE" not in self._hidden_fields:
            raise DrugEyeError("Failed to extract ASP.NET __VIEWSTATE from the search page.")

    # ---- Parsing -----------------------------------------------------------

    @staticmethod
    def _clean_cell(fragment: str) -> str:
        """Strip tags/entities from a table cell into a single line."""
        text = re.sub(r"<[^>]+>", "", fragment)
        text = unescape(text).replace("\xa0", " ")
        return re.sub(r"\s+", " ", text).strip()

    @staticmethod
    def _clean_text(fragment: str) -> str:
        """Convert an HTML fragment to readable plain text, preserving line breaks."""
        text = re.sub(r"<br\s*/?>", "\n", fragment, flags=re.I)
        text = re.sub(r"<[^>]+>", "", text)
        text = unescape(text).replace("\xa0", " ")
        lines = [re.sub(r"[ \t\r\f\v]+", " ", ln).strip() for ln in text.splitlines()]
        out: List[str] = []
        for ln in lines:
            if ln == "" and (not out or out[-1] == ""):
                continue
            out.append(ln)
        return "\n".join(out).strip()

    @staticmethod
    def _extract_title(row_html: str, css_class: str) -> Optional[str]:
        """Extract the ``title`` attribute of the element carrying ``css_class``."""
        pattern_class_first = (
            r"class=['\"][^'\"]*\b" + re.escape(css_class) + r"\b[^'\"]*['\"]"
            r"[^>]*\btitle=['\"]([^'\"]*)['\"]"
        )
        pattern_title_first = (
            r"\btitle=['\"]([^'\"]*)['\"][^>]*"
            r"class=['\"][^'\"]*\b" + re.escape(css_class) + r"\b"
        )
        for pattern in (pattern_class_first, pattern_title_first):
            match = re.search(pattern, row_html, re.I)
            if match:
                return match.group(1).strip()
        return None

    @staticmethod
    def compute_image_name(gname: str) -> str:
        """Compute the custom image id used by the page's JavaScript.

        JS: ``imgnamee = (drugposo * drugposo * 18) + 12131415`` where
        ``drugposo`` is the numeric ``gname`` (``title`` of the alto/geno cell).
        """
        n = int(str(gname).strip())
        return str(n * n * 18 + 12131415)

    @classmethod
    def build_image_url(cls, gname: str, base_url: str) -> str:
        """Build the direct custom-image URL for a drug's numeric ``gname``.

        The image is served from the site root as
        ``/drugeye_custom_images/<image_id>.jpg``. Not every drug has one (the
        page's JS falls back to a Google image search on 404).
        """
        image_name = cls.compute_image_name(gname)
        parsed = urlparse(base_url.rstrip("/"))
        origin = f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme else "http://www.drugeye.pharorg.com"
        return f"{origin}/drugeye_custom_images/{image_name}.jpg"

    @classmethod
    def _enrich_record(cls, record: DrugRecord, base_url: str) -> None:
        base = base_url.rstrip("/")
        if record.more_title:
            record.more_url = (
                f"{base}/{cls.DETAILS_PAGE}?passed={quote(record.more_title, safe='')}"
            )
        if record.gname:
            record.similars_url = (
                f"{base}/{cls.SEARCH_PAGE}?gname={quote(record.gname + 'geno', safe='')}"
            )
            record.alternatives_url = (
                f"{base}/{cls.SEARCH_PAGE}?gname={quote(record.gname + 'alto', safe='')}"
            )
            try:
                image_name = cls.compute_image_name(record.gname)
                record.image_url = cls.build_image_url(record.gname, base_url)
                record.show_image_url = (
                    f"{base}/{cls.SHOW_IMAGE_PAGE}?gname={quote(image_name, safe='')}"
                )
            except (TypeError, ValueError):
                pass

    @staticmethod
    def _extract_table(html: str, table_id: str = "MyTable") -> Optional[str]:
        """Return the inner HTML of ``<table id=...>``, handling nested tables."""
        opening = re.search(
            r"<table\b[^>]*\bid=['\"]" + re.escape(table_id) + r"['\"][^>]*>",
            html,
            re.I,
        )
        if not opening:
            return None
        depth = 1
        for tag in re.compile(r"<(/?)table\b[^>]*>", re.I).finditer(html, opening.end()):
            if tag.group(1):
                depth -= 1
                if depth == 0:
                    return html[opening.end() : tag.start()]
            else:
                depth += 1
        return None

    @classmethod
    def _parse_search_results(cls, html: str, base_url: str) -> List[DrugRecord]:
        """Parse a ``<table id="MyTable">`` results table into records."""
        table_html = cls._extract_table(html, "MyTable")
        if not table_html:
            return []

        # The per-record options row contains a nested <table class='opto'>.
        # Pull those out first so row splitting below only sees flat rows.
        opto_pattern = re.compile(
            r"<table\b[^>]*\bclass=['\"]?[^'\">]*opto[^'\">]*['\"]?[^>]*>(.*?)</table>",
            re.S | re.I,
        )
        opto_blocks = opto_pattern.findall(table_html)
        flat_html = opto_pattern.sub("", table_html)

        records: List[DrugRecord] = []
        detail_rows: List[str] = []
        current: Optional[DrugRecord] = None

        def finish_current() -> None:
            nonlocal current, detail_rows
            if current is None:
                return
            if len(detail_rows) >= 1:
                current.generic = detail_rows[0] or None
            if len(detail_rows) >= 2:
                current.category = detail_rows[1] or None
            if len(detail_rows) >= 3:
                current.manufacturer = detail_rows[2] or None
            if current.name:
                records.append(current)
            current = None
            detail_rows = []

        for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", flat_html, re.S | re.I):
            cells = re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S | re.I)
            if not cells:
                continue
            if len(cells) >= 2:
                name = cls._clean_cell(cells[0])
                price = cls._clean_cell(cells[1])
                if not name:
                    continue
                finish_current()
                current = DrugRecord(name=name, price=price or None)
            elif current is not None:
                text = cls._clean_cell(cells[0])
                if text:
                    detail_rows.append(text)
        finish_current()

        for record, opto in zip(records, opto_blocks):
            record.gname = cls._extract_title(opto, "geno") or cls._extract_title(opto, "alto")
            record.more_title = cls._extract_title(opto, "moro")
            record.image_hint = cls._extract_title(opto, "imigo")
            cls._enrich_record(record, base_url)

        return records

    # ---- Public API --------------------------------------------------------

    def search(self, term: str, button: str = "search") -> List[DrugRecord]:
        """Search for drugs by name and return parsed result records.

        Args:
            term: Search text. English brand/generic names work; Arabic text is
                accepted and echoed back but the site does not match it (see README).
            button: One of ``search``, ``ex``, ``g``, ``p``, ``ph``, ``help``.
                ``search`` is the default "search" button; ``g`` searches by
                generic name and returns up to 100 results.
        """
        if not term or not term.strip():
            raise ValueError("Search term must not be empty.")
        key = button.lower().strip()
        if key not in self.BUTTONS:
            raise ValueError(
                f"Unknown button {button!r}. Choose from: {', '.join(self.BUTTONS)}"
            )
        button_name, button_value = self.BUTTONS[key]

        self.ensure_session()
        payload = dict(self._hidden_fields)
        payload["ttt"] = term
        payload.setdefault("TttHelper", "drug eye welcome you")
        payload[button_name] = button_value

        resp = self._request(
            "POST",
            self._search_page_url(),
            data=payload,
            headers={
                "Referer": self._search_page_url(),
                "Origin": self._origin(),
            },
        )

        # Refresh hidden fields from the postback response for the next search.
        new_hidden = self._extract_hidden_fields(resp.text)
        if new_hidden.get("__VIEWSTATE"):
            self._hidden_fields = new_hidden

        return self._parse_search_results(resp.text, self.base_url)

    def get_details(self, drug_name: str) -> DrugDetails:
        """Fetch the "more" details page for a drug name (``apiforus/gi.aspx``)."""
        if not drug_name or not drug_name.strip():
            raise ValueError("drug_name must not be empty.")
        url = self._details_page_url()
        resp = self._request(
            "GET",
            url,
            params={"passed": drug_name},
            headers={"Referer": self._search_page_url()},
        )
        return self._parse_details(resp.text, resp.url)

    def get_details_for_record(self, record: DrugRecord) -> DrugDetails:
        """Fetch details using a search result's ``more_title`` (falling back to its name)."""
        return self.get_details(record.more_title or record.name)

    def _parse_details(self, html: str, source_url: str) -> DrugDetails:
        name: Optional[str] = None
        price: Optional[str] = None
        values: List[str] = []

        table_html = self._extract_table(html, "MyTable")
        if table_html:
            for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", table_html, re.S | re.I):
                cells = re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S | re.I)
                if len(cells) >= 2 and name is None and not values:
                    name = self._clean_cell(cells[0]) or None
                    price = self._clean_cell(cells[1]) or None
                elif len(cells) == 1:
                    text = self._clean_text(cells[0])
                    if text:
                        values.append(text)

        category: Optional[str] = None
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

    def fetch_gname_page(
        self,
        gname: str,
        kind: str = "geno",
        *,
        attempts: int = 2,
    ) -> List[DrugRecord]:
        """Fetch a ``?gname=<code>geno|alto`` page (similars / alternatives).

        Site quirk discovered while testing: the first such request from a fresh
        session returns the full list, while a repeated request on the same
        session returns an empty table. Each attempt therefore uses a fresh
        session, and an empty result is retried once.
        """
        kind = kind.lower().strip()
        if kind not in ("geno", "alto"):
            raise ValueError("kind must be 'geno' or 'alto'")
        code = str(gname).strip()
        if not code:
            raise ValueError("gname must not be empty.")
        url = self._search_page_url()
        params = {"gname": code + kind}

        last_records: List[DrugRecord] = []
        for attempt in range(1, max(1, attempts) + 1):
            session = self._new_session()
            resp = self._request(
                "GET",
                url,
                session=session,
                params=params,
                headers={"Referer": self._search_page_url()},
            )
            last_records = self._parse_search_results(resp.text, self.base_url)
            if last_records:
                return last_records
            if attempt < attempts:
                time.sleep(0.7 * attempt)
        return last_records

    def get_similars(self, gname: str) -> List[DrugRecord]:
        """Drugs sharing the same generic/group (page's ``?gname=<id>geno``)."""
        return self.fetch_gname_page(gname, "geno")

    def get_alternatives(self, gname: str) -> List[DrugRecord]:
        """Alternative drugs for a gname (page's ``?gname=<id>alto``)."""
        return self.fetch_gname_page(gname, "alto")

    def get_image_info(self, gname: str, *, check_exists: bool = False) -> ImageInfo:
        """Return the computed custom-image URL and the rendered show-image page src."""
        code = str(gname).strip()
        image_name = self.compute_image_name(code)
        image_url = self.build_image_url(code, self.base_url)
        page_url = f"{self.base_url}/{self.SHOW_IMAGE_PAGE}"
        info = ImageInfo(
            gname=code,
            image_name=image_name,
            image_url=image_url,
            show_image_url=f"{page_url}?gname={quote(image_name, safe='')}",
        )
        try:
            resp = self._request(
                "GET",
                page_url,
                params={"gname": image_name},
                headers={"Referer": self._search_page_url()},
            )
            src = re.search(r"<img\b[^>]*\bsrc=['\"]([^'\"]+)['\"]", resp.text, re.I)
            if src:
                info.rendered_src = urljoin(resp.url, unescape(src.group(1)))
        except DrugEyeError:
            pass
        if check_exists:
            try:
                head = self.session.head(
                    image_url,
                    timeout=self.timeout,
                    allow_redirects=True,
                    verify=self.verify_tls,
                )
                info.exists = head.status_code == 200
            except requests.RequestException:
                info.exists = False
        return info


__all__ = [
    "DrugEyeClient",
    "DrugEyeError",
    "DrugRecord",
    "DrugDetails",
    "ImageInfo",
    "DEFAULT_BASE_URL",
]
