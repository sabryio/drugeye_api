"""
DrugEye (drugeye.pharorg.com) API client.

Reverse-engineered from the ASP.NET WebForms search app at:
  /drugeyeapp/android-search/drugeye-android-live-go.aspx

This client replicates the browser's form posts (including __VIEWSTATE etc.)
and parses the HTML results into structured records. No authentication was
observed for the public search endpoints.
"""

from __future__ import annotations

import os
import re
import time
from dataclasses import asdict, dataclass
from html import unescape
from pathlib import Path
from typing import Dict, List, Optional
from urllib.parse import quote

import requests


# ---------------------------------------------------------------------------
# .env loader (no external dependency)
# ---------------------------------------------------------------------------

def load_dotenv(path: Optional[Path] = None) -> None:
    """Load KEY=VALUE pairs from a .env file into os.environ (if not already set)."""
    env_path = path or Path(__file__).with_name(".env")
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        # Do not override an explicitly set environment variable.
        os.environ.setdefault(key, value)


load_dotenv()


# ---------------------------------------------------------------------------
# Data models
# ---------------------------------------------------------------------------

@dataclass
class DrugRecord:
    """A single drug search result."""

    name: str
    price: Optional[str] = None
    generic: Optional[str] = None
    category: Optional[str] = None
    company: Optional[str] = None
    gname: Optional[str] = None  # numeric id used by geno/alto/image endpoints
    more_title: Optional[str] = None  # title passed to gi.aspx?passed=
    image_hint: Optional[str] = None  # short name used by the page's image search
    more_url: Optional[str] = None
    similars_url: Optional[str] = None
    alternatives_url: Optional[str] = None
    image_url: Optional[str] = None
    show_image_url: Optional[str] = None

    def to_dict(self) -> Dict[str, Optional[str]]:
        return asdict(self)


@dataclass
class DrugDetails:
    """Details returned by apiforus/gi.aspx?passed=<drug_name>."""

    name: Optional[str]
    price: Optional[str]
    details_text: Optional[str]
    category: Optional[str]
    raw_html_length: int
    source_url: str

    def to_dict(self) -> Dict[str, Optional[str | int]]:
        return asdict(self)


# ---------------------------------------------------------------------------
# Client
# ---------------------------------------------------------------------------

class DrugEyeClient:
    """
    Client for the DrugEye ASP.NET WebForms search application.

    The app uses ASP.NET postbacks. Each POST must include the hidden fields
    (__VIEWSTATE, __VIEWSTATEGENERATOR, __EVENTVALIDATION, etc.) from the
    most recent response. This client manages that state automatically.
    """

    SEARCH_PAGE = "drugeye-android-live-go.aspx"
    DETAILS_PAGE = "apiforus/gi.aspx"
    SHOW_IMAGE_PAGE = "drugeye-show-image.aspx"

    # Button name -> value mapping as observed in the page markup.
    BUTTONS: Dict[str, tuple[str, str]] = {
        "search": ("b1", "search"),       # default/general search
        "ex": ("BtnSearchEx", "Ex"),      # exact/extended search
        "g": ("BG", "G"),                 # generic/group search
        "p": ("BP", "P"),                 # price-related search
        "ph": ("Button1", "PH"),          # pharmacy/search variant
        "help": ("BtnHelp", "H"),         # help
    }

    def __init__(
        self,
        base_url: Optional[str] = None,
        timeout: Optional[int] = None,
        user_agent: Optional[str] = None,
        max_retries: int = 3,
        retry_backoff: float = 1.5,
    ) -> None:
        self.base_url = (
            base_url
            or os.environ.get("DRUGEYE_BASE_URL", "").strip()
            or "http://www.drugeye.pharorg.com/drugeyeapp/android-search"
        ).rstrip("/")
        self.timeout = int(timeout or os.environ.get("DRUGEYE_TIMEOUT", "30"))
        self.user_agent = (
            user_agent
            or os.environ.get("DRUGEYE_USER_AGENT", "").strip()
            or "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
        self.max_retries = max_retries
        self.retry_backoff = retry_backoff

        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": self.user_agent,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
                "Connection": "keep-alive",
            }
        )
        self._hidden_fields: Dict[str, str] = {}
        self._last_url: Optional[str] = None

    # ---- HTTP helpers -----------------------------------------------------

    def _request(self, method: str, url: str, **kwargs) -> requests.Response:
        kwargs.setdefault("timeout", self.timeout)
        last_exc: Optional[Exception] = None
        for attempt in range(1, self.max_retries + 1):
            try:
                resp = self.session.request(method, url, **kwargs)
                resp.raise_for_status()
                # The site serves UTF-8 content; requests may mis-detect.
                if not resp.encoding or resp.encoding.lower() in ("iso-8859-1", "windows-1252"):
                    apparent = (resp.apparent_encoding or "utf-8").lower()
                    resp.encoding = "utf-8" if "utf" in apparent else (resp.apparent_encoding or "utf-8")
                self._last_url = resp.url
                return resp
            except requests.RequestException as exc:
                last_exc = exc
                if attempt >= self.max_retries:
                    break
                time.sleep(self.retry_backoff * attempt)
        raise RuntimeError(f"Request failed after {self.max_retries} attempts: {last_exc}") from last_exc

    def _search_page_url(self) -> str:
        return f"{self.base_url}/{self.SEARCH_PAGE}"

    def _origin(self) -> str:
        m = re.match(r"^(https?://[^/]+)", self.base_url, re.I)
        return m.group(1) if m else "http://www.drugeye.pharorg.com"

    # ---- ASP.NET state ----------------------------------------------------

    @staticmethod
    def _extract_hidden_fields(html: str) -> Dict[str, str]:
        """Extract all hidden input fields from an ASP.NET page."""
        fields: Dict[str, str] = {}

        # Match <input ... type="hidden" ...> in either attribute order.
        for tag in re.finditer(r"<input\b[^>]*\btype=[\"']hidden[\"'][^>]*>", html, re.I):
            t = tag.group(0)
            name_m = re.search(r'\bname=["\']([^"\']+)["\']', t)
            value_m = re.search(r'\bvalue=["\']([^"\']*)["\']', t, re.S)
            if name_m:
                fields[name_m.group(1)] = unescape(value_m.group(1)) if value_m else ""

        # Also catch hidden inputs where attributes appear in uncommon order.
        for tag in re.finditer(r"<input\b[^>]*\bname=[\"'](__[^\"']+|Passgenericname)[\"'][^>]*>", html, re.I):
            t = tag.group(0)
            if re.search(r'\btype=["\']hidden["\']', t, re.I):
                name_m = re.search(r'\bname=["\']([^"\']+)["\']', t)
                value_m = re.search(r'\bvalue=["\']([^"\']*)["\']', t, re.S)
                if name_m and name_m.group(1) not in fields:
                    fields[name_m.group(1)] = unescape(value_m.group(1)) if value_m else ""

        return fields

    def ensure_session(self, force: bool = False) -> None:
        """Fetch the search page to establish session cookies and viewstate."""
        if self._hidden_fields and not force:
            return
        resp = self._request("GET", self._search_page_url())
        self._hidden_fields = self._extract_hidden_fields(resp.text)
        if "__VIEWSTATE" not in self._hidden_fields:
            raise RuntimeError("Failed to extract ASP.NET __VIEWSTATE from search page.")

    # ---- Parsing ----------------------------------------------------------

    @staticmethod
    def _clean_html(fragment: str) -> str:
        """Convert an HTML fragment to readable plain text (keeps line breaks)."""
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
    def _clean_cell(fragment: str) -> str:
        """Strip tags/entities from a table cell fragment into a single line."""
        text = re.sub(r"<[^>]+>", "", fragment)
        text = unescape(text).replace("\xa0", " ")
        return re.sub(r"\s+", " ", text).strip()

    @classmethod
    def _parse_search_results(cls, html: str, base_url: str) -> List[DrugRecord]:
        """Parse the MyTable search results into DrugRecord objects."""
        m = re.search(r'<table[^>]*id=["\']MyTable["\'][^>]*>(.*?)</table>', html, re.S | re.I)
        if not m:
            return []
        table_html = m.group(1)
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", table_html, re.S | re.I)

        results: List[DrugRecord] = []
        i = 0
        while i < len(rows):
            row = rows[i]
            tds = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S | re.I)
            # Main record row: 2 cells (name, price) and not an options row.
            if len(tds) == 2 and "opto" not in row.lower():
                name = cls._clean_cell(tds[0])
                price = cls._clean_cell(tds[1]) or None
                rec = DrugRecord(name=name, price=price)

                # Consume following detail rows until the options row.
                j = i + 1
                detail_values: List[str] = []
                while j < len(rows) and "opto" not in rows[j].lower():
                    detail_tds = re.findall(r"<td[^>]*>(.*?)</td>", rows[j], re.S | re.I)
                    if len(detail_tds) == 1:
                        val = cls._clean_cell(detail_tds[0])
                        if val:
                            detail_values.append(val)
                    j += 1

                # Map detail values by observed position: generic, category, company.
                if len(detail_values) >= 1:
                    rec.generic = detail_values[0]
                if len(detail_values) >= 2:
                    rec.category = detail_values[1]
                if len(detail_values) >= 3:
                    rec.company = detail_values[2]

                # Options row with similars/alternatives/more/images links.
                if j < len(rows) and "opto" in rows[j].lower():
                    opt = rows[j]
                    rec.gname = cls._extract_title(opt, "geno") or cls._extract_title(opt, "alto")
                    rec.more_title = cls._extract_title(opt, "moro")
                    rec.image_hint = cls._extract_title(opt, "imigo")

                    if rec.more_title:
                        rec.more_url = (
                            base_url.rstrip("/") + "/apiforus/gi.aspx?passed=" + quote(rec.more_title, safe="")
                        )
                    if rec.gname:
                        rec.similars_url = (
                            base_url.rstrip("/") + "/" + cls.SEARCH_PAGE + "?gname=" + quote(rec.gname + "geno", safe="")
                        )
                        rec.alternatives_url = (
                            base_url.rstrip("/") + "/" + cls.SEARCH_PAGE + "?gname=" + quote(rec.gname + "alto", safe="")
                        )
                        rec.image_url = cls.build_image_url(rec.gname, base_url)
                        rec.show_image_url = (
                            base_url.rstrip("/") + "/" + cls.SHOW_IMAGE_PAGE + "?gname=" + quote(cls.compute_image_name(rec.gname), safe="")
                        )
                    j += 1

                if rec.name:
                    results.append(rec)
                i = j
            else:
                i += 1
        return results

    @staticmethod
    def _extract_title(row_html: str, css_class: str) -> Optional[str]:
        """Extract the title attribute for an element carrying the given CSS class."""
        # class before title
        m = re.search(
            r"class=['\"][^'\"]*\b" + re.escape(css_class) + r"\b[^'\"]*['\"][^>]*title=['\"]([^'\"]*)['\"]",
            row_html,
            re.I,
        )
        if m:
            return m.group(1).strip()
        # title before class
        m = re.search(
            r"title=['\"]([^'\"]*)['\"][^>]*class=['\"][^'\"]*\b" + re.escape(css_class) + r"\b",
            row_html,
            re.I,
        )
        if m:
            return m.group(1).strip()
        return None

    @staticmethod
    def compute_image_name(gname: str) -> str:
        """
        Compute the custom image filename base used by the page's JS.

        JS: imgnamee = (drugposo * drugposo * 18) + 12131415
        where drugposo is the numeric gname/title from the alto/geno cell.
        """
        n = int(str(gname).strip())
        return str((n * n * 18) + 12131415)

    @classmethod
    def build_image_url(cls, gname: str, base_url: str) -> str:
        """
        Build the direct custom image URL for a drug gname.

        Note: not every drug has a custom image; the page falls back to a
        Google image search when the custom image is missing.
        """
        img_name = cls.compute_image_name(gname)
        m = re.match(r"^(https?://[^/]+)", base_url.rstrip("/"), re.I)
        host = m.group(1) if m else "http://www.drugeye.pharorg.com"
        return f"{host}/drugeye_custom_images/{img_name}.jpg"

    # ---- Public API -------------------------------------------------------

    def search(self, term: str, button: str = "search") -> List[DrugRecord]:
        """
        Search for drugs by name (English or Arabic).

        Args:
            term: Search term, e.g. "paracetamol" or "باراسيتامول".
            button: Which search button to simulate. One of:
                - "search" (default, 'b1' / general search)
                - "ex"     ('BtnSearchEx' / exact/extended search)
                - "g"      ('BG' / generic/group search)
                - "p"      ('BP' / price-related search)
                - "ph"     ('Button1' / pharmacy/search variant)
                - "help"   ('BtnHelp' / help)

        Returns:
            List of DrugRecord objects parsed from the results table.
        """
        if not term or not term.strip():
            raise ValueError("Search term must not be empty.")
        button_key = button.lower().strip()
        if button_key not in self.BUTTONS:
            raise ValueError(f"Unknown button {button!r}. Choose from: {', '.join(self.BUTTONS)}")
        btn_name, btn_value = self.BUTTONS[button_key]

        self.ensure_session()
        payload = dict(self._hidden_fields)
        payload["ttt"] = term
        # Preserve TttHelper as the site does; not strictly required but harmless.
        payload.setdefault("TttHelper", "drug eye welcome you")
        payload[btn_name] = btn_value

        resp = self._request(
            "POST",
            self._search_page_url(),
            data=payload,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": self._origin(),
                "Referer": self._search_page_url(),
            },
        )

        # Refresh hidden fields for the next postback.
        new_hidden = self._extract_hidden_fields(resp.text)
        if new_hidden.get("__VIEWSTATE"):
            self._hidden_fields = new_hidden

        return self._parse_search_results(resp.text, self.base_url)

    def get_details(self, drug_name: str) -> DrugDetails:
        """
        Fetch drug details from apiforus/gi.aspx?passed=<drug_name>.

        Args:
            drug_name: The drug name/title (usually DrugRecord.more_title or .name).

        Returns:
            DrugDetails with parsed fields and the source URL.
        """
        url = self.base_url.rstrip("/") + "/apiforus/gi.aspx?passed=" + quote(drug_name, safe="")
        resp = self._request("GET", url, headers={"Referer": self._search_page_url()})
        return self._parse_details(resp.text, url)

    def get_details_for_record(self, record: DrugRecord) -> DrugDetails:
        """Convenience: fetch details using a search result record."""
        key = record.more_title or record.name
        return self.get_details(key)

    def _parse_details(self, html: str, source_url: str) -> DrugDetails:
        """Parse the gi.aspx details page."""
        m = re.search(r'<table[^>]*id=["\']MyTable["\'][^>]*>(.*?)</table>', html, re.S | re.I)
        name: Optional[str] = None
        price: Optional[str] = None
        category: Optional[str] = None
        detail_parts: List[str] = []

        if m:
            table_html = m.group(1)
            rows = re.findall(r"<tr[^>]*>(.*?)</tr>", table_html, re.S | re.I)
            for idx, row in enumerate(rows):
                tds = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S | re.I)
                if len(tds) == 2 and idx == 0:
                    name = self._clean_cell(tds[0]) or None
                    price = self._clean_cell(tds[1]) or None
                elif len(tds) == 1:
                    text = self._clean_html(tds[0])
                    if not text:
                        continue
                    # Heuristic: short single-line value after a long detail block is category.
                    if detail_parts and len(text) < 60 and "\n" not in text:
                        category = text
                    else:
                        detail_parts.append(text)

        details_text = "\n\n".join(detail_parts).strip() or None
        return DrugDetails(
            name=name,
            price=price,
            details_text=details_text,
            category=category,
            raw_html_length=len(html),
            source_url=source_url,
        )

    def fetch_page_by_gname(self, gname: str, kind: str = "geno") -> List[DrugRecord]:
        """
        Fetch a page by gname parameter (as the page's JS does).

        Args:
            gname: Numeric gname id.
            kind: "geno" for similars/generic group, "alto" for alternatives.

        Returns:
            Parsed DrugRecord list from the resulting page.
        """
        kind = kind.lower().strip()
        if kind not in ("geno", "alto"):
            raise ValueError("kind must be 'geno' or 'alto'")
        url = self._search_page_url() + "?gname=" + quote(str(gname).strip() + kind, safe="")
        resp = self._request("GET", url, headers={"Referer": self._search_page_url()})
        # Refresh hidden fields so a subsequent POST works from this state.
        new_hidden = self._extract_hidden_fields(resp.text)
        if new_hidden.get("__VIEWSTATE"):
            self._hidden_fields = new_hidden
        return self._parse_search_results(resp.text, self.base_url)

    def get_similars(self, gname: str) -> List[DrugRecord]:
        """Fetch similars for a gname (page's ?gname=<id>geno)."""
        return self.fetch_page_by_gname(gname, "geno")

    def get_alternatives(self, gname: str) -> List[DrugRecord]:
        """Fetch alternatives for a gname (page's ?gname=<id>alto)."""
        return self.fetch_page_by_gname(gname, "alto")


# ---------------------------------------------------------------------------
# CLI / quick smoke test
# ---------------------------------------------------------------------------

def _print_record(rec: DrugRecord, index: int) -> None:
    print(f"  [{index}] {rec.name}")
    print(f"      price: {rec.price} | generic: {rec.generic}")
    print(f"      category: {rec.category} | company: {rec.company}")
    print(f"      gname: {rec.gname} | more_url: {rec.more_url}")


def main() -> None:
    client = DrugEyeClient()
    print(f"DrugEye client -> {client.base_url}")
    print("Establishing session and fetching search page...")
    client.ensure_session()
    print(f"  Session ready. VIEWSTATE length: {len(client._hidden_fields.get('__VIEWSTATE', ''))}")
    print()

    queries = [
        ("paracetamol", "search"),
        ("aspirin", "search"),
        ("amoxicillin", "search"),
        ("باراسيتامول", "search"),
        ("أسبرين", "search"),
    ]

    first_record: Optional[DrugRecord] = None
    for term, button in queries:
        print(f"=== Search: {term!r} (button={button}) ===")
        try:
            results = client.search(term, button=button)
        except Exception as exc:
            print(f"  ERROR: {exc}")
            print()
            continue
        print(f"  Found {len(results)} result(s)")
        for i, rec in enumerate(results[:5], 1):
            _print_record(rec, i)
        if results and first_record is None:
            first_record = results[0]
        print()

    # Demonstrate details endpoint
    if first_record:
        print(f"=== Details for: {first_record.name!r} ===")
        try:
            details = client.get_details_for_record(first_record)
            print(f"  name: {details.name}")
            print(f"  price: {details.price}")
            print(f"  category: {details.category}")
            print(f"  source: {details.source_url}")
            if details.details_text:
                preview = details.details_text[:400].replace("\n", " ")
                print(f"  details (preview): {preview}...")
        except Exception as exc:
            print(f"  ERROR fetching details: {exc}")
        print()

        # Demonstrate gname pages
        if first_record.gname:
            print(f"=== Similars (geno) for gname={first_record.gname} ===")
            try:
                sims = client.get_similars(first_record.gname)
                print(f"  Found {len(sims)} similar(s)")
                for i, rec in enumerate(sims[:3], 1):
                    _print_record(rec, i)
            except Exception as exc:
                print(f"  ERROR: {exc}")
            print()

            print(f"=== Alternatives (alto) for gname={first_record.gname} ===")
            try:
                alts = client.get_alternatives(first_record.gname)
                print(f"  Found {len(alts)} alternative(s)")
                for i, rec in enumerate(alts[:3], 1):
                    _print_record(rec, i)
            except Exception as exc:
                print(f"  ERROR: {exc}")
            print()

    print("Done.")


if __name__ == "__main__":
    main()
