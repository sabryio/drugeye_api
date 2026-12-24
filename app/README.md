# DrugEye Desktop

Windows-native Fluent explorer for the DrugEye medicine catalog, built with
Tauri 2, React 19, `@ui-sdk/react` headless components, and typed Rust ↔
TypeScript IPC through `@sabryio/orpc-tauri`.

The window reuses the existing `drugeye-api` Rust crate (`../rust`) through
Tauri commands, so the Python and Rust clients in the repository root remain
the single implementation of the live DrugEye protocol.

## Features

- Search DrugEye with all six observed submit buttons (`search`, `ex`, `g`, `p`,
  `ph`, `help`), with guidance and example terms for each mode.
- Inspect a result in two panels: a keyboard-navigable result list and a tabbed
  Inspector for **Overview**, **Similars**, **Alternatives**, and **Image**.
- Lazy-load each inspector tab only when opened, caching results per record and
  tab; retry failed requests inline.
- Overview shows catalog facts, the full `gi.aspx` details table, and record
  endpoints with copy buttons.
- Similars and Alternatives list linked products from `?gname=<code>geno` and
  `?gname=<code>alto`.
- Image shows the product preview with fallback source, the optional
  "Check file exists" HEAD probe, and copyable image URLs.
- Light/dark Fluent theme toggle persisted in `localStorage`
  (`drugeye.theme`), recent searches (`drugeye.recentSearches`), `Ctrl+K`
  focus shortcut, loading skeletons, empty states, and typed error notices.
- Custom Windows-native title bar with the Fluent app icon, draggable brand
  header, centered live-source status, and themed minimize, maximize/restore,
  and close controls. The icon source is `public/drugeye.svg`; regenerate all
  platform assets with `bun run tauri icon public/drugeye.svg`.
- Flash-free startup: the native window is created hidden and non-white
  (`backgroundColor: "#12141a"`), `index.html` paints the resolved theme
  background before the bundled CSS loads, and `useWindowReveal` shows the
  window after React commits the first themed frame. A Rust page-load fallback
  reveals the window even if the frontend fails to boot.

## Commands

Run from `app/` with Bun (`@jsr` registry is configured in `.npmrc`):

```powershell
bun install
bun run dev        # Vite frontend only (http://localhost:1420)
bun run typecheck  # tsc --noEmit
bun run build      # typecheck + production Vite bundle -> dist/
bun run tauri dev  # desktop window with live reload
bun run tauri build
```

Rust backend checks:

```powershell
cd app/src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo check
```

The app reads the same `DRUGEYE_*` environment variables / `.env` as the Rust
and Python clients (`DRUGEYE_BASE_URL`, `DRUGEYE_TIMEOUT`,
`DRUGEYE_MAX_ATTEMPTS`, `DRUGEYE_VERIFY_TLS`, `DRUGEYE_USER_AGENT`).

## Architecture

```
app/
  src/
    rpc/
      contract.ts      Zod schemas + oRPC contract; route keys are the Rust command names
      client.ts        TauriLink + createORPCClient
    lib/
      api.ts           typed API wrappers, ORPC error -> AppErrorInfo mapping
      constants.ts     search mode metadata, examples
      format.ts        record keys, details lookup, host/time/number helpers
      clipboard.ts     Clipboard API with legacy fallback
      types.ts         inspector tab + search phase types
    hooks/
      useResource.ts       lazy, cached, race-safe async resources
      useTheme.ts          persisted light/dark theme
      useWindowReveal.ts   reveals the hidden startup window after first themed paint
      useRecentSearches.ts persisted recent searches
    components/
      TitleBar.tsx         custom Fluent window chrome (drag region + window controls)
      Sidebar.tsx          NavigationView-style inspector nav, recents, live source card
      SearchBar.tsx        search input group, mode Select, examples
      ResultsPanel.tsx     ui-sdk Listbox results with skeletons/empty/error states
      Inspector.tsx        ui-sdk Tabs for Overview / Similars / Alternatives / Image
      OverviewTab.tsx      catalog facts, lazy details lookup, endpoint URLs
      RelatedTab.tsx       shared Similars/Alternatives list
      ImageTab.tsx         existence probe + image preview + URLs
      ...                  Fact, UrlRow, ClipboardButton, EmptyState, ErrorNotice, ImagePreview
    styles.css        Fluent light/dark tokens, Mica-like backdrop, component styling
  src-tauri/
    src/lib.rs          Tauri builder, Windows DWM chrome setup, command registration
    src/commands.rs     async commands serialized over Mutex<Option<DrugEyeClient>>
    src/dto.rs          serde DTOs mapped from drugeye-api domain models
    src/error.rs        AppError { defined, code, message, data }
    src/window_chrome.rs Windows 11 rounded corners + borderless DWM polish
    capabilities/default.json  window control + drag + theme permissions
    tauri.conf.json     window + bundle config (undecorated window, shadow/rounded corners)
  public/drugeye.svg    Fluent eye + capsule app icon / favicon source
```

### IPC contract

Every oRPC route key matches a registered Tauri command (`search`,
`get_details`, `get_similars`, `get_alternatives`, `get_image_info`,
`runtime_info`). Inputs are wrapped in an `{ input: ... }` envelope so Tauri
maps the top-level key to the Rust command's `input` parameter. Rust validates
every input again in the domain layer because webview code can invoke commands
directly.

`RequestsDrugCatalog` keeps ASP.NET session state and is not thread-safe, so
commands share one lazily initialized `DrugEyeClient` behind a
`tokio::sync::Mutex`. Errors serialize as
`{ defined, code, message, data }` with codes `INVALID_INPUT`, `INVALID_URL`,
`MISSING_VIEWSTATE`, and `UPSTREAM`, matching the contract's `.errors(...)`
declarations and the `@sabryio/orpc-tauri` error converter.

## Future Enhancements

### Favorites and multi-drug comparison

The highest-value workflow upgrade. Users frequently need to compare prices,
active ingredients, manufacturers, and alternatives across a shortlist of
medicines before making a decision. The app currently handles one record at a
time.

- **Favorites tray** — pin any result with a keyboard shortcut or toolbar button; persisted to disk via Tauri's store plugin. The tray lives in the sidebar alongside recents.
- **Side-by-side comparison view** — select 2–4 pinned medicines and open a comparison table showing price, `price_number`, generic name, category, manufacturer, and available alternatives in aligned columns.
- **Derived price-per-unit column** — calculate and display unit cost where `price_number` and a pack-size hint are available, so the comparison table is actionable, not just informational.
- **Alternatives price table** — in the Alternatives tab, show an inline price comparison table instead of a plain list, so cost comparison is instant without pinning.

### Persistent cache, prefetch, and offline history

The `DrugEyeClient` currently lives behind a single `Mutex<Option<DrugEyeClient>>`
that serializes all requests. Parallel prefetching requires either a small
session pool or per-request session initialization.

- **Disk-backed result cache** — persist the last N search results, details, similars, and alternatives to disk (Tauri's app data dir). Re-opening the app restores the last session immediately.
- **Background prefetch** — when a record is selected, pre-fetch its similars and alternatives so tab switches feel instant. The Rust commands and `useResource` hook are both already in place; the blocker is the serialized mutex.
- **Session pool in Rust** — replace `Mutex<Option<DrugEyeClient>>` with a small pool (2–3 clients) so prefetch requests don't queue behind active searches.
- **Stale-while-revalidate** — serve cached data immediately on load, re-fetch in the background, and show a "stale" badge with the last-fetched timestamp until the refresh completes.
- **Retry countdown UI** — the `UPSTREAM` error already carries `attempts`; surface a "retrying in 3 s…" countdown instead of a static error notice.
- **Price history chart** — `price_number` accumulates over sessions in the local cache; plot the trend for a drug across time with a lightweight canvas chart, no backend changes needed.

### Command palette and deep keyboard workflow

The existing `Ctrl+K` focus shortcut is a foundation. A full palette turns the
app into a keyboard-first tool.

- **Command palette** — extend `Ctrl+K` into a palette that covers recent searches, search mode switching, inspector tab navigation, favorites actions, and copy commands. No mouse required for any common workflow.
- **Tab shortcuts** — `1`–`4` jump to Overview / Similars / Alternatives / Image when the inspector has focus.
- **Back/forward history** — `Alt+Left` / `Alt+Right` navigate through the search and selection history within a session, matching browser and Windows Explorer conventions.
- **Global Windows hotkey** — register a system-wide shortcut (e.g. `Ctrl+Shift+D`) to bring the window forward or open a mini floating search bar from the system tray without switching away from the current app.
- **Arrow-key result navigation** — arrow keys move through the results list, `Enter` selects; focus management in `ResultsPanel` and `App.tsx`.
- **Search history with frequency ranking** — weight sidebar entries by recency and repetition count so the most-used lookups surface at the top. `useRecentSearches` tracks entries; it needs a count dimension and a sort pass.
- **Fuzzy / typo-tolerant filtering** — client-side fuzzy match over the loaded result set so a misspelling still surfaces the right drug.

### Shareable output

- **Structured copy** — extend `ClipboardButton` to offer plain text, JSON, and a CSV row for a full drug record or a comparison table, with source URL and fetch timestamp included.
- **Print / PDF export** — Tauri's webview can print; a clean single-drug summary sheet or multi-drug comparison table for clinical or procurement use.
- **Annotation notes** — attach a free-text note to any drug record, stored locally alongside the favorites. Useful for "check stock", "discontinued", or pricing remarks.

### Trust and filtering cues

- **Live vs cached status** — show whether displayed data came from a live fetch or the local cache, and when it was last fetched, in the existing live-source status area in `TitleBar`.
- **Result sorting and filtering** — sort the result list by price, manufacturer, or category; filter by a text substring or by whether a `gname` or image is present.

### Performance measurement

- **Local telemetry** — record time-to-first-result, per-tab load latency, and error/retry counts in a rolling in-memory log (never sent anywhere). Surface p95 time-to-first-result in the settings/debug panel as a baseline for regression detection.
- **Debug log panel** — show raw request/response payloads and per-request timing in a collapsible drawer, useful when the upstream changes its HTML structure.

### App shell and operations

- **Settings page** — expose `base_url`, `timeout_ms`, `verify_tls`, `user_agent` (all present in `RuntimeInfoDto`) as an editable form, removing the need to rebuild the binary when the server URL changes.
- **Resizable panel layout** — a drag handle between `ResultsPanel` and `Inspector` for smaller screens or narrower windows.
- **Multi-window detach** — pop the inspector out as a separate window for use on a second monitor while the main window stays on results.
- **Auto-update** — wire Tauri's updater plugin to a GitHub release so the app self-updates silently.

## Notes

- Product images are loaded directly from the DrugEye host in the webview; the
  image tab does not open external browser tabs, so no opener plugin is
  included. URLs are copyable instead.
- The result list uses stable keys derived from the record fields plus the row
  index, so duplicate catalog rows remain distinguishable.
- The window uses native decorations disabled (`decorations: false`) so
  `TitleBar.tsx` can render the Fluent chrome. `data-tauri-drag-region="deep"`
  drives dragging from the title bar (including the brand block and blank
  space) and double-click maximize/restore through Tauri; buttons inside the
  bar remain clickable. `capabilities/default.json` adds explicit
  `core:window` permissions for `start-dragging`, `minimize`,
  `toggle-maximize`, `close`, `is-maximized`, `set-theme`, and `show` on top
  of `core:default`.
- `window_chrome.rs` asks DWM for rounded corners
  (`DWMWA_WINDOW_CORNER_PREFERENCE`) and removes the default border color
  (`DWMWA_BORDER_COLOR`) so the custom title bar sits flush with the Windows 11
  shadow frame from `"shadow": true`. `useTheme` also calls
  `getCurrentWindow().setTheme(theme)` so native menus and frame effects follow
  the in-app theme toggle.
- Startup uses `"visible": false` in `tauri.conf.json` so WebView2 never shows
  an unstyled white canvas. The inline script/style in `index.html` resolves
  the persisted or system theme and paints `#12141a` (dark) or `#eef1f6`
  (light) before the React bundle mounts. `useWindowReveal.ts` calls
  `getCurrentWindow().show()` on the first animation frame with a 160 ms timer
  fallback (hidden webviews can throttle `requestAnimationFrame`), while
  `lib.rs` schedules a 1.5 s `on_page_load`/`PageLoadEvent::Finished` fallback
  so a failed renderer cannot leave the window hidden.
