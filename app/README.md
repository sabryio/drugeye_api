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
