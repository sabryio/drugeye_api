# DrugEye API Client

Typed clients — layered Python 3.11+ (`pydantic`, `pydantic-settings`,
`structlog`, `requests`, `beautifulsoup4`) and async Rust (`reqwest` 0.13.5) —
for the DrugEye Android live drug search site:

```
http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx
```

The API surface was reverse-engineered with
[`reverse-api-engineer`](https://github.com/kalil0321/reverse-api-engineer)
(RAE) driven by the **OpenCode 2** backend (`@opencode/cli@2.6.6`, model
`opencode/big-pickle`) and managed with **uv**. The RAE-generated client was
then verified against the live site, packaged, restructured into a clean
architecture, and ported to Rust.

## Quick start (Python)

```powershell
uv sync                    # create .venv and install drugeye + dev tools
uv run drugeye-demo        # live demo (console script; same as example_usage.py)
uv run example_usage.py    # live demo via the repo-root wrapper
uv run pytest              # offline test suite (96 tests, 1 live test skipped)
```

Optional tooling and live test:

```powershell
uv run ruff format --check .
uv run ruff check .
uv run ty check
$env:DRUGEYE_LIVE = "1"; uv run pytest -m live
```

### Library usage

New code should import from the installed `drugeye` package:

```python
from drugeye import DrugEyeSettings, configure_logging, create_client

configure_logging(level="INFO", json=False)  # structlog -> stderr
client = create_client()  # reads DRUGEYE_* env / .env

results = client.search("paracetamol")  # default "search" button
for record in results:
    print(record.name, record.price, record.gname, record.generic, record.manufacturer)

top = results[0]
details = client.get_details_for_record(top)  # apiforus/gi.aspx?passed=<name>
print(details.name, details.price, details.category, details.price_number)
print(details.description)

similars = client.get_similars(top.gname)  # ?gname=<code>geno
alternatives = client.get_alternatives(top.gname)  # ?gname=<code>alto
info = client.get_image_info(top.gname, check_exists=True)
print(info.image_url, info.exists)
```

Inputs are validated with pydantic; failures raise `InvalidInputError`
(subclass of `DrugEyeError` and `ValueError`). I/O failures raise
`UpstreamError` (with `.url` and `.attempts`), and a missing ASP.NET view state
raises `MissingViewStateError`. Models are frozen pydantic models with
`.to_dict()` for compatibility with 0.1 scripts.

The original single-module API still works through the `api_client.py` facade:

```python
from api_client import DrugEyeClient

client = DrugEyeClient(timeout=20, max_attempts=6)
results = client.search("paracetamol")
```

`DrugEyeClient` subclasses `DrugEyeService`, accepts the legacy keyword
arguments, and keeps `BUTTONS`, `compute_image_name`, `build_image_url`, the
models/errors, and `configure_logging` importable from `api_client`.

### Architecture

```
src/drugeye/
  domain/          pure models and protocol helpers (no I/O)
    errors.py        DrugEyeError, InvalidInputError, UpstreamError, MissingViewStateError
    models.py        frozen pydantic DrugRecord, DrugDetails, ImageInfo, SearchButton
    urls.py          URL builders, gname validation, image-id formula
  application/     use cases and ports (depends only on domain)
    queries.py       pydantic query models + InvalidInputError translation
    ports.py         DrugCatalog Protocol (output port)
    service.py       DrugEyeService use cases + structlog events/durations
  infrastructure/  adapters (settings, logging, HTTP, HTML parsing)
    settings.py      DrugEyeSettings (pydantic-settings, DRUGEYE_* prefix)
    logging.py       configure_logging() for structlog console/JSON
    http.py          HttpTransport Protocol, RequestsTransport (retries/backoff)
    parser.py        DrugEyeHtmlParser (BeautifulSoup)
    gateway.py       RequestsDrugCatalog (implements DrugCatalog)
  factory.py       composition root: create_catalog(), create_client()
  cli.py           live demo used by `drugeye-demo` and example_usage.py
  __init__.py      public exports and __version__ = "0.2.0"
```

- Dependencies point inward: `infrastructure -> application -> domain`.
  `DrugEyeService` depends on the `DrugCatalog` Protocol, so tests inject a
  fake catalog and the real adapter is wired only in `factory.py`.
- Structured logging uses `structlog` events such as
  `drugeye.search.started/completed/failed`, `drugeye.details.*`,
  `drugeye.similars.*`, `drugeye.alternatives.*`, `drugeye.image.*`,
  `drugeye.gname.empty_table`, and `drugeye.http.retry/failed`. Events carry
  durations (`duration_ms`), result counts, and sanitized request details; logs
  go to stderr so demo output on stdout stays pipe-friendly.

### Configuration

Settings come from `DRUGEYE_*` environment variables or `.env` (see
`.env.example`); explicit constructor arguments win over both.

| Variable                  | Default                                                    | Meaning                                                |
| ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------ |
| `DRUGEYE_BASE_URL`        | `http://www.drugeye.pharorg.com/drugeyeapp/android-search` | App base URL                                           |
| `DRUGEYE_TIMEOUT`         | `20`                                                       | Read timeout (seconds)                                 |
| `DRUGEYE_CONNECT_TIMEOUT` | `8`                                                        | Connect timeout (seconds)                              |
| `DRUGEYE_MAX_ATTEMPTS`    | `6`                                                        | Attempts per HTTP request                              |
| `DRUGEYE_RETRY_BACKOFF`   | `0.8`                                                      | Linear backoff between retries (seconds)               |
| `DRUGEYE_VERIFY_TLS`      | `1`                                                        | Verify TLS certificates (only relevant for `https://`) |
| `DRUGEYE_USER_AGENT`      | Chrome 120 UA                                              | Browser User-Agent header                              |
| `DRUGEYE_LOG_LEVEL`       | `INFO`                                                     | structlog filtering level                              |
| `DRUGEYE_LOG_JSON`        | `0`                                                        | `1` emits one JSON log line per event                  |

## Reverse-engineered API

Base: `http://www.drugeye.pharorg.com/drugeyeapp/android-search/`

| Endpoint                                   | Method | Purpose                                                                                                                                                                              |
| ------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `drugeye-android-live-go.aspx`             | `GET`  | Search page; returns session cookies and the hidden ASP.NET fields (`__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `__EVENTVALIDATION`).                                                     |
| `drugeye-android-live-go.aspx`             | `POST` | Form postback. Fields: the hidden fields above, `ttt` (search text), `TttHelper`, and one submit button (see below). Response HTML contains `<table id="MyTable">` with the results. |
| `drugeye-android-live-go.aspx`             | `GET`  | `?gname=<code>geno` → similar drugs; `?gname=<code>alto` → alternatives. Same results table markup.                                                                                  |
| `apiforus/gi.aspx?passed=<drug name>`      | `GET`  | "More" details page. `MyTable` rows: name + price, a long description, a green category row. An unknown name returns an empty table.                                                 |
| `drugeye-show-image.aspx?gname=<image id>` | `GET`  | Renders `<img src="../../../drugeye_custom_images/<image id>.jpg">`.                                                                                                                 |

### Search result row layout

Each result in `MyTable` is five `<tr>` rows:

1. **name** (class `celldata mitrfont`) + **price** (e.g. `27`, `1.5`)
2. **generic / active ingredient** (e.g. `PARACETAMOL(ACETAMINOPHEN)`)
3. **category** (green, e.g. `antipyretic`)
4. **manufacturer** (blue-violet, e.g. `GENESIS PHARMACEUTICALS`)
5. **options row**: nested `table.opto` with cells `.geno` (similars id), `.alto` (alternatives id), `.moro` (title for the "more" link), `.imigo` (image search hint). The numeric `title` of `.geno`/`.alto` is the `gname` code.

### Submit buttons

Names/values observed in the page markup, configurable via
`client.search(term, button=...)`:

| `button`           | Posted field     | Observed for `"paracetamol"` |
| ------------------ | ---------------- | ---------------------------- |
| `search` (default) | `b1=search`      | 10 results                   |
| `g`                | `BG=G`           | 100 generic-name results     |
| `ex`               | `BtnSearchEx=Ex` | 0 results                    |
| `p`                | `BP=P`           | 0 results                    |
| `ph`               | `Button1=PH`     | 1 unrelated result           |
| `help`             | `BtnHelp=H`      | help page, no results        |

Button semantics are not documented by the site; `search` and `g` are the
useful ones observed. The endpoint URL-encodes spaces as `%20` in Python
(`quote(..., safe="")`), which the ASP.NET endpoint accepts; Rust `reqwest`
uses `+` for the same query parameters.

### Image URL formula

From the page's JavaScript:

```
image_id = gname * gname * 18 + 12131415
image_url = http://www.drugeye.pharorg.com/drugeye_custom_images/<image_id>.jpg
```

Example: `gname=6307` → `728139897`. `drugeye-show-image.aspx?gname=728139897`
returns the page, but the `.jpg` itself returned 404 for the codes tested; the
site's own JS falls back to a Google image search when the image is missing.
`client.get_image_info(gname, check_exists=True)` returns the URLs and performs
an optional `HEAD` check.

## Site quirks handled by the client

- **No authentication** — the endpoints are public; only ASP.NET session
  cookies and hidden fields are required. The client refreshes the hidden fields
  after every postback.
- **Intermittent timeouts** — the server occasionally drops or hangs
  connections. Requests are retried (default 6 attempts) with linear backoff.
- **Browser-style `Accept` header triggers hangs** — sending
  `Accept: text/html,application/xhtml+xml,...` caused repeated read timeouts
  from the same host, while `Accept: */*` answered immediately. Both clients
  send `*/*` for this reason.
- **`?gname=` pages return data only once per fresh session** — a second
  `geno`/`alto` request on the same HTTP session (Python `requests.Session` or
  Rust `reqwest::Client`) returns an empty `MyTable` (8744-byte page).
  `get_similars()` / `get_alternatives()` therefore open a fresh session per
  request and retry once if the table is empty.
- **Arabic search terms** — UTF-8 Arabic text is accepted and echoed back
  correctly, but the site does not match it (tested `باراسيتامول` and `أسبرين`:
  both return the same 5 unrelated items, `ASTRANERVE`, `CYANOTAB12`, ...).
  Unknown English terms return 0 results. Use English names for real results.
  The Python demo forces UTF-8 stdout so the Arabic term prints cleanly even
  when output is redirected on Windows.
- **HTTPS certificate** — port 443 answers but the certificate does not match
  `www.drugeye.pharorg.com`. Default is plain HTTP (the URL in the original
  site). If you need HTTPS, use
  `DrugEyeSettings(base_url="https://www.drugeye.pharorg.com/drugeyeapp/android-search", verify_tls=False)`
  (or `DrugEyeClient("https://...", verify_tls=False)`).

## Rust client (`reqwest` 0.13.5)

The same API is ported to async Rust in `rust/` using the latest `reqwest`
(`0.13.5`, with `cookies` and `form` features), `scraper` 0.29,
`tokio` 1, `thiserror` 2 and `url` 2.5. The Rust crate mirrors the Python
clean architecture and rich domain model. Requires Rust 1.85+ (crate is on
edition 2021).

```powershell
cd rust
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test           # 28 offline tests (19 unit + 9 fixture tests)
cargo run            # live demo (drugeye-demo)
```

### Architecture

```
rust/src/
  domain/            pure errors, validated models, URL helpers (no I/O)
    errors.rs        DrugEyeError, Result
    models.rs        DrugName, Gname, SearchButton, GnameKind, DrugRecord,
                     DrugDetails, ImageInfo + behaviour/invariants
    urls.rs          URL builders, image-id formula
  application/       use cases and ports (depends only on domain)
    queries.rs       SearchQuery validation
    ports.rs         DrugCatalog async trait (output port)
    service.rs       DrugEyeService use cases
  infrastructure/    adapters (settings, HTTP, HTML parsing, gateway)
    settings.rs      DrugEyeConfig (DRUGEYE_* environment / .env)
    http.rs          HttpTransport trait, ReqwestTransport (retries/backoff)
    parser.rs        DrugEyeHtmlParser (scraper)
    gateway.rs       RequestsDrugCatalog (implements DrugCatalog)
  factory.rs         composition root: create_catalog(), create_client()
  client.rs          backward-compatible DrugEyeClient facade
  cli.rs             live demo used by drugeye-demo
  lib.rs             module wiring + public re-exports
```

- Dependencies point inward: `infrastructure -> application -> domain`.
  `DrugEyeService` depends on the `DrugCatalog` port, so tests inject a fake
  transport and the live gateway is wired only in `factory.rs`.
- The domain enforces input invariants with validated newtypes and enums
  (`DrugName`, numeric `Gname`, `SearchButton`, `GnameKind`), and models expose
  behaviour (price-number extraction, link derivation, `details_key()`,
  `is_empty()`, image info construction) plus getters instead of mutable public
  fields.
- `ReqwestTransport` keeps the site quirks: retries with linear backoff,
  `Accept: */*`, and optional `danger_accept_invalid_certs(!verify_tls)`.
  `RequestsDrugCatalog` refreshes ASP.NET hidden fields and retries `gname`
  pages with a fresh cookie session per attempt.

### Library usage

```rust
use drugeye_api::{DrugEyeClient, Gname};

#[tokio::main]
async fn main() -> drugeye_api::Result<()> {
    let mut client = DrugEyeClient::new()?;

    let results = client.search("paracetamol", "search").await?;
    let top = &results[0];
    println!(
        "{} {:?} {:?}",
        top.name(),
        top.price(),
        top.gname().map(Gname::as_str)
    );

    let details = client.get_details_for_record(top).await?;
    println!("{:?} {:?}", details.category(), details.price_number());

    if let Some(gname) = top.gname().map(Gname::as_str) {
        let similars = client.get_similars(gname).await?;         // 95
        let alternatives = client.get_alternatives(gname).await?; // 100
        let info = client.get_image_info(gname, true).await?;     // HEAD check
        println!("{} {}", similars.len(), alternatives.len());
        println!("{} exists={:?}", info.image_url(), info.exists());
    }
    Ok(())
}
```

Types: `DrugEyeClient`, `DrugEyeService`, `DrugCatalog`, `SearchQuery`,
`DrugRecord`, `DrugDetails`, `ImageInfo`, `DrugName`, `Gname`, `GnameKind`,
`SearchButton`, `DrugEyeConfig`, `DrugEyeError`. Pure helpers
`parse_search_results`, `parse_details`, `extract_hidden_fields`,
`compute_image_name` and `build_image_url` are tested offline against the same
captured HTML fixtures as the Python client. Configuration reads the same
environment variables / `.env` (`DRUGEYE_BASE_URL`, `DRUGEYE_TIMEOUT`,
`DRUGEYE_CONNECT_TIMEOUT`, `DRUGEYE_MAX_ATTEMPTS`, `DRUGEYE_RETRY_BACKOFF`,
`DRUGEYE_USER_AGENT`, `DRUGEYE_VERIFY_TLS`).

Verified live with `cargo run`:

- 10 results for `paracetamol` with name, price, generic, category,
  manufacturer, `gname` and links.
- Details for the first result: price `27L.E`, category `antipyretic`, full
  description text.
- 95 similars (`geno`), 100 alternatives (`alto`), image id `728139897`
  (HEAD reports 404, so `exists=Some(false)`).
- Arabic `باراسيتامول` returns 5 unrelated records (site does not match Arabic).
- Button `g` returns 100 generic results.

Rust specifics: `reqwest` encodes spaces in query URLs as `+` (for example
`?passed=PARACETAGEN+1+...`), which the ASP.NET endpoint accepts. The client
uses HTTP by default and only calls `danger_accept_invalid_certs(!verify_tls)`
when HTTPS is configured, same as the Python client.

## Desktop app (Tauri 2 + React 19)

`app/` is a Windows-native Fluent desktop explorer built on the same
`drugeye-api` Rust crate. It combines Tauri 2, React 19, headless
`@ui-sdk/react` / `@ui-sdk/core` components styled with custom CSS, and typed
Rust ↔ TypeScript IPC through `@sabryio/orpc-tauri` with oRPC beta packages
(`2.0.0-beta.55`). The existing Python and Rust clients above are unchanged and
the desktop backend calls them through the Rust library API.

```powershell
cd app
bun install          # Bun; .npmrc maps @jsr to https://npm.jsr.io
bun run typecheck    # tsc --noEmit
bun run build        # typecheck + production Vite bundle
bun run tauri dev    # desktop window with Vite hot reload
bun run tauri build
```

- **Search** - all six observed submit buttons (`search`, `ex`, `g`, `p`, `ph`,
  `help`) with per-mode guidance, example chips, recent searches, and `Ctrl+K`
  focus.
- **Results + Inspector** - keyboard-navigable result listbox beside tabbed
  **Overview**, **Similars**, **Alternatives**, and **Image** panels. Each tab
  fetches and caches its Rust command result via TanStack Query; loading, empty,
  and error states are rendered inline with retry actions.
- **Overview** - catalog facts, full `gi.aspx` details (`passed=` key derived
  from `more_title` when present), stale badge, and copyable record endpoints.
- **Similars / Alternatives** - generic lists from `?gname=<code>geno` and
  `?gname=<code>alto` using the existing fresh-session retry logic, with stale
  badge support.
- **Image** - preview with source fallback, optional "Check file exists" HEAD
  probe, and copyable image URLs (no external opener plugin).
- **Persistent cache** - TanStack Query with `@tanstack/react-query-persist-client`
  and a thin `@tauri-apps/plugin-store` adapter persists the full query cache to
  `drugeye-cache-query.json`; results appear instantly on reopen with a stale
  badge until the background refetch completes.
- **Prefetch on selection** - selecting a result prefetches its details,
  similars, and alternatives so inspector tabs open without a loading skeleton.
- **Custom Fluent title bar + app icon** - draggable undecorated window chrome
  with the DrugEye eye/capsule brand icon, centered live-source status, and
  native-feeling minimize, maximize/restore, and close controls; generated
  platform icons are in `app/src-tauri/icons/` from `app/public/drugeye.svg`.
- **Theme** - light/dark Fluent tokens persisted in `localStorage`
  (`drugeye.theme`), with a translucent Mica-backed acrylic-style surface,
  rounded cards, and Segoe UI Variable typography.
- **Flash-free translucent startup** - the native window starts hidden,
  transparent, and `noRedirectionBitmap`-enabled with a Windows 11 Mica
  backdrop; the themed first React frame is revealed only after
  `DOMContentLoaded` plus a paint frame, with a Rust page-load fallback, so
  startup never exposes a white WebView2 canvas.

IPC routes match the Tauri command names (`search`, `get_details`,
`get_similars`, `get_alternatives`, `get_image_info`, `runtime_info`) with an
`{ input: ... }` envelope. `RequestsDrugCatalog` is not thread-safe, so
`AppState` serializes calls through `tokio::sync::Mutex<Option<DrugEyeClient>>`
and initializes the client lazily. Domain errors cross IPC as
`{ defined, code, message, data }` with `INVALID_INPUT`, `INVALID_URL`,
`MISSING_VIEWSTATE`, and `UPSTREAM`, matching the oRPC contract and error
converter. See `app/README.md` for file-level architecture.

## Project layout

```
src/drugeye/            # layered Python package (domain / application / infrastructure)
api_client.py           # backward-compatible facade (DrugEyeClient + re-exports)
example_usage.py        # live demo wrapper -> drugeye.cli.main()
tests/
  unit/                 # models, queries, urls, settings, logging, http, parser, gateway, service, factory
  integration/test_live.py  # opt-in live smoke test (DRUGEYE_LIVE=1)
  fixtures/*.html       # captured search / details / gname / empty pages
  fakes.py, helpers.py  # test doubles and HTML builders
pyproject.toml          # uv project metadata, ruff + ty configuration
.env.example            # default configuration
uv.lock                 # locked dependency graph
rust/Cargo.toml         # reqwest 0.13.5, scraper 0.29, tokio, thiserror, url
rust/src/
  domain/               # errors, rich models, URL helpers (no I/O)
  application/          # queries, DrugCatalog port, DrugEyeService
  infrastructure/       # settings, HTTP transport, HTML parser, gateway
  factory.rs, client.rs, cli.rs, main.rs, lib.rs
rust/tests/parsing.rs   # fixture-based parsing tests
app/                    # Tauri 2 + React 19 desktop explorer (Bun, oRPC, ui-sdk)
  src/                  # React UI, oRPC contract/client, contexts, hooks, Fluent styles
  src-tauri/            # Tauri commands, DTOs, AppError, DWM window chrome, icons
  public/, index.html   # favicon + Vite entry
scripts/reverse_engineer_the_20261223_121654/
                        # raw RAE output + probe captures (run 5a213a9b0b51)
```

## Verification

- `uv sync` installs `drugeye-api 0.2.0` in editable form with runtime deps
  `beautifulsoup4`, `pydantic`, `pydantic-settings`, `requests`, `structlog`
  and dev tools `pytest`, `ruff`, `ty`, `types-beautifulsoup4`, `types-requests`.
- `uv run ruff format --check .` → 38 files already formatted;
  `uv run ruff check .` → all checks passed; `uv run ty check` → all checks
  passed.
- `uv run pytest` → 96 passed, 1 skipped in ~2s (live test is opt-in).
  Coverage includes frozen pydantic models and price parsing, query
  validation, URL/image helpers, pydantic-settings env/.env precedence, structlog
  console/JSON renderers, transport retries/timeouts/UTF-8 decoding/HEAD checks,
  gateway hidden-field refresh and fresh-session `gname` retry, service use
  cases with a fake catalog and captured log events, legacy facade, and parser
  tests against HTML captured from the live site.
- `$env:DRUGEYE_LIVE = "1"; uv run pytest -m live` → 1 passed against the live
  site.
- `uv run drugeye-demo` was run live (exit 0): 10 results for `paracetamol`,
  full details for the first result (price `27L.E`, category `antipyretic`,
  description), 95 similars and 100 alternatives for `gname=6307`, image id
  `728139897` (`exists=False`), 5 unrelated items for the Arabic term, and 100
  results for the `g` button; structured logs appeared on stderr.
- `cd rust && cargo fmt --check && cargo clippy --all-targets -- -D warnings`
  → clean; `cargo test` → 28 passing offline tests (19 unit tests covering
  domain, application, parser and fake-transport gateway behaviour + 9 fixture
  integration tests), and `cargo run` was run live with the same results
  (10 / details / 95 / 100 / 5 Arabic / 100).
- Desktop app: `bun run typecheck` and `bun run build` pass; `cargo fmt --check`,
  `cargo clippy --all-targets -- -D warnings`, `cargo check`, and `cargo test`
  pass in `app/src-tauri`; `bun run tauri build --debug --no-bundle` produces
  `target/debug/app.exe`. The launched app was verified live: initial state and
  runtime info, `paracetamol` search (10 results, auto-selected first record,
  details `27L.E` / `antipyretic`), Similars (95), Alternatives (100), Image
  (id `728139897`, preview fallback, `exists=false` after toggling "Check file
  exists"), `G` mode (100 records), Help mode empty state, `Ctrl+K` focus,
  Enter-to-search, recent searches, and light/dark theme switching. Custom
  window chrome was verified live on the freshly built debug binary: generated
  icon in the title bar and taskbar, physical title-bar drag, right-edge resize
  down to the 1024 px minimum (subtitle collapses, controls stay 44 px),
  physical double-click maximize/restore, physical maximize/restore and
  minimize buttons, close control exiting the process cleanly, Windows 11
  rounded corners/shadow, dark and light title bars, and live status pill
  updates (`Live · www.drugeye.pharorg.com`). Transparent Mica startup was
  verified on the rebuilt debug binary: CDP reported `rgba(0, 0, 0, 0)` for
  `html`/`body`, `rgba(..., 0.72)` for the `.app-frame` surface, and
  `<html data-dom-ready="true">`; cold-launch center sampling every ~4 ms in
  both persisted themes showed the hidden window reveal into the Mica-blended
  UI without any pure white (`255,255,255`) frame (dark settles to dark
  translucent surfaces, light to `251,251,251` content over a blurred desktop
  tint), with no white border at the rounded corners; `paracetamol` still
  returns 10 results and maximize/restore, the theme switch, and the Mica
  tint change all remain functional.

## How RAE was set up

- Installed with `uv tool install reverse-api-engineer` (v0.19.0).
- `~/.reverse-api/config.json`: `sdk: opencode`, `opencode_provider: opencode`,
  `opencode_model: big-pickle`, `agent_provider: auto`, `output_language: python`.
- The first `npx` cache entry for `@opencode/cli@2.6.6` was corrupt and failed
  `serve`; clearing `%LOCALAPPDATA%\npm-cache\_npx\<hash>` fixed startup.
- Capturing the site through Playwright in headless Chrome was blocked
  (`net::ERR_BLOCKED_BY_CLIENT` / certificate error on HTTPS), so the agent
  probed the endpoints directly with Python `requests` over HTTP.
- RAE run id: `5a213a9b0b51`; raw generated client and probe HTML live in
  `scripts/reverse_engineer_the_20261223_121654/` and
  `~/.reverse-api/runs/scripts/5a213a9b0b51/`.
