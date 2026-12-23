# DrugEye API Client

Typed clients — Python (`requests`, uv project) and async Rust (`reqwest`
0.13.5) — for the DrugEye Android live drug search site:

```
http://www.drugeye.pharorg.com/drugeyeapp/android-search/drugeye-android-live-go.aspx
```

The API surface was reverse-engineered with
[`reverse-api-engineer`](https://github.com/kalil0321/reverse-api-engineer)
(RAE) driven by the **OpenCode 2** backend (`@opencode/cli@2.6.6`, model
`opencode/big-pickle`) and managed with **uv**. The RAE-generated client was
then verified against the live site, hardened, packaged as a uv project, and
ported to Rust.

## Quick start (Python)

```powershell
uv sync
uv run example_usage.py
uv run pytest -q
```

`uv sync` creates `.venv` with the single runtime dependency (`requests`) plus
`pytest` for the offline parsing tests.

### Library usage

```python
from api_client import DrugEyeClient

client = DrugEyeClient()

results = client.search("paracetamol")          # default "search" button
for record in results:
    print(record.name, record.price, record.gname, record.generic, record.manufacturer)

top = results[0]
details = client.get_details_for_record(top)    # apiforus/gi.aspx?passed=<name>
print(details.name, details.price, details.category)
print(details.description)

similars = client.get_similars(top.gname)       # ?gname=<code>geno
alternatives = client.get_alternatives(top.gname)  # ?gname=<code>alto
```

Configuration comes from the environment or `.env` (see `.env.example`):
`DRUGEYE_BASE_URL`, `DRUGEYE_TIMEOUT`, `DRUGEYE_USER_AGENT`,
`DRUGEYE_VERIFY_TLS`.

## Reverse-engineered API

Base: `http://www.drugeye.pharorg.com/drugeyeapp/android-search/`

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `drugeye-android-live-go.aspx` | `GET` | Search page; returns session cookies and the hidden ASP.NET fields (`__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `__EVENTVALIDATION`). |
| `drugeye-android-live-go.aspx` | `POST` | Form postback. Fields: the hidden fields above, `ttt` (search text), `TttHelper`, and one submit button (see below). Response HTML contains `<table id="MyTable">` with the results. |
| `drugeye-android-live-go.aspx` | `GET` | `?gname=<code>geno` → similar drugs; `?gname=<code>alto` → alternatives. Same results table markup. |
| `apiforus/gi.aspx?passed=<drug name>` | `GET` | "More" details page. `MyTable` rows: name + price, a long description, a green category row. An unknown name returns an empty table. |
| `drugeye-show-image.aspx?gname=<image id>` | `GET` | Renders `<img src="../../../drugeye_custom_images/<image id>.jpg">`. |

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

| `button` | Posted field | Observed for `"paracetamol"` |
| --- | --- | --- |
| `search` (default) | `b1=search` | 10 results |
| `g` | `BG=G` | 100 generic-name results |
| `ex` | `BtnSearchEx=Ex` | 0 results |
| `p` | `BP=P` | 0 results |
| `ph` | `Button1=PH` | 1 unrelated result |
| `help` | `BtnHelp=H` | help page, no results |

Button semantics are not documented by the site; `search` and `g` are the
useful ones observed.

### Image URL formula

From the page's JavaScript:

```
image_id = gname * gname * 18 + 12131415
image_url = http://www.drugeye.pharorg.com/drugeye_custom_images/<image_id>.jpg
```

Example: `gname=6307` → `728139897`. `drugeye-show-image.aspx?gname=728139897`
returns the page, but the `.jpg` itself returned 404 for the codes tested; the
site's own JS falls back to a Google image search when the image is missing.
`DrugEyeClient.get_image_info(gname, check_exists=True)` returns the URLs and
performs an optional `HEAD` check.

## Site quirks handled by the client

- **No authentication** — the endpoints are public; only ASP.NET session
  cookies and hidden fields are required. The client refreshes the hidden fields
  after every postback.
- **Intermittent timeouts** — the server occasionally drops or hangs
  connections. Requests are retried up to 6 times with backoff.
- **Browser-style `Accept` header triggers hangs** — sending
  `Accept: text/html,application/xhtml+xml,...` caused repeated read timeouts
  from the same host, while `Accept: */*` answered immediately. The client
  sends `*/*` for this reason.
- **`?gname=` pages return data only once per fresh session** — a second
  `geno`/`alto` request on the same HTTP session (Python `requests.Session` or
  Rust `reqwest::Client`) returns an empty `MyTable` (8744-byte page).
  `get_similars()` / `get_alternatives()` therefore open a fresh session per
  request and retry once if the table is empty.
- **Arabic search terms** — UTF-8 Arabic text is accepted and echoed back
  correctly, but the site does not match it (tested `باراسيتامول` and `أسبرين`:
  both return the same 5 unrelated items, `ASTRANERVE`, `CYANOTAB12`, ...).
  Unknown English terms return 0 results. Use English names for real results.
- **HTTPS certificate** — port 443 answers but the certificate does not match
  `www.drugeye.pharorg.com`. Default is plain HTTP (the URL in the original
  site). If you need HTTPS, pass
  `DrugEyeClient("https://www.drugeye.pharorg.com/drugeyeapp/android-search", verify_tls=False)`.

## Rust client (`reqwest` 0.13.5)

The same API is ported to async Rust in `rust/` using the latest `reqwest`
(`0.13.5`, with `cookies` and `form` features), `scraper` 0.29,
`tokio` 1 and `thiserror` 2. Requires Rust 1.85+ (crate is on edition 2021).

```powershell
cd rust
cargo run            # live demo (drugeye-demo)
cargo test           # 11 offline tests (2 unit + 9 fixture tests)
```

### Library usage

```rust
use drugeye_api::DrugEyeClient;

#[tokio::main]
async fn main() -> drugeye_api::Result<()> {
    let mut client = DrugEyeClient::new()?;

    let results = client.search("paracetamol", "search").await?;
    let top = &results[0];
    println!("{} {:?} {:?}", top.name, top.price, top.gname);

    let details = client.get_details_for_record(top).await?;
    println!("{:?} {:?}", details.category, details.price_number());

    if let Some(gname) = top.gname.as_deref() {
        let similars = client.get_similars(gname).await?;         // 95
        let alternatives = client.get_alternatives(gname).await?; // 100
        let info = client.get_image_info(gname, true).await?;     // HEAD check
        println!("{} {}", similars.len(), alternatives.len());
        println!("{} exists={:?}", info.image_url, info.exists);
    }
    Ok(())
}
```

Types: `DrugEyeClient`, `DrugRecord`, `DrugDetails`, `ImageInfo`,
`DrugEyeConfig`, `DrugEyeError`. Pure helpers `parse_search_results`,
`parse_details`, `extract_hidden_fields`, `compute_image_name` and
`build_image_url` are tested offline against the same captured HTML fixtures
as the Python client. Configuration reads the same environment variables /
`.env` (`DRUGEYE_BASE_URL`, `DRUGEYE_TIMEOUT`, `DRUGEYE_MAX_ATTEMPTS`,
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

## Project layout

```
api_client.py           # DrugEyeClient, DrugRecord, DrugDetails, ImageInfo
example_usage.py        # live demo (search, details, similars, alternatives, buttons)
tests/test_parsing.py   # offline parsing tests against captured HTML
tests/fixtures/*.html   # captured search / details / gname / empty pages
pyproject.toml          # uv project metadata
.env.example            # default configuration
rust/Cargo.toml         # reqwest 0.13.5, scraper 0.29, tokio, thiserror
rust/src/lib.rs         # async client + parser + unit tests
rust/src/main.rs        # live demo binary (drugeye-demo)
rust/tests/parsing.rs   # fixture-based parsing tests
scripts/reverse_engineer_the_20261223_121654/
                        # raw RAE output + probe captures (run 5a213a9b0b51)
```

## Verification

- `uv run pytest -q` → 8 passing offline tests (fixtures captured from the live
  site): hidden-field extraction, 10-result search parsing, 95-result gname
  parsing, details parsing, empty tables, image-id math, input validation.
- `uv run example_usage.py` was run against the live site: 10 results for
  `paracetamol`, full details for the first result (price `27L.E`, category
  `antipyretic`, description), 95 similars and 100 alternatives, 5 items for
  the Arabic term, and 100 results for the `g` button.
- `cd rust && cargo test` → 11 passing offline tests, and `cargo run` was run
  live with the same results (10 / details / 95 / 100 / 5 Arabic / 100).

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
