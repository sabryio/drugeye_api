# Specification verification failures

**Date**: 2026-12-25
**Status**: Remediation complete, all items closed
**Source**: Verification of specs 0001, 0002, and 0003 against the running app
**Branch**: `fix/spec-verification-remediation`

This file tracks every failed acceptance criterion and every specification conflict found during verification. Each item is closed only after a rerun of the relevant runtime or static check passes.

## Summary

| Spec | Criterion | Status | Kind |
| ---- | --------- | ------ | ---- |
| 0001 | AC-3 | Closed | Failure |
| 0001 | AC-4 | Closed | Failure |
| 0001 | AC-9 | Closed | Failure |
| 0002 | AC-1 | Closed | Failure |
| 0002 | AC-2 | Closed | Failure |
| 0002 | AC-5 | Closed | Failure |
| 0002 | AC-6 | Closed | Failure |
| 0002 | AC-7 | Closed | Failure |
| 0003 | AC-1 | Closed | Failure |
| 0003 | AC-2 | Closed | Conflict |
| 0003 | AC-5 | Closed | Conflict |

## 0001 Favorites and multi-drug comparison

### 0001 AC-3: absent favorite should open in a standalone inspector view

**Status**: Closed

**Requirement**: The sidebar lists favorites newest first. Clicking a favorite selects it in the results list when present in the current search output, or opens it in a standalone inspector view otherwise.

**Observed**: In `app/src/App.tsx`, `handleSelectFavorite` passes `null` to `handleSelect` when the favorite is absent from the current results. `SearchContext` then clears `selectedRecord`, and `Inspector` renders the `"Nothing selected"` placeholder instead of the favorite record. Runtime evidence: `0001-absent-favorite-click.png` and `0001-head-flows.json`.

**Fix target**: Keep the favorite record selected in the inspector even when it is not in the current results list, while leaving the results list unselected.

**Resolution**: `handleSelectFavorite` selects by result entry ID when the record is in the current results and otherwise calls `selectRecord(record)` to show the standalone inspector. Runtime recheck: with ibuprofen results on screen, clicking the paracetamol favorite showed `PARACETAMOL-ADWIC 500 MG 20 TABS.` in the inspector, zero selected result rows, and no placeholder. Evidence: `0001-favorites-inspector-tray-remediation.json`, `0001-absent-favorite-standalone-inspector.png`. Present-favorite selection also stayed in sync with the selected row.

### 0001 AC-4: add to comparison tray from the Favorites section

**Status**: Closed

**Requirement**: A user can add any drug record from the results list, the inspector header, or the Favorites section to the comparison tray. With a full tray the add control is disabled and shows a tooltip.

**Observed**: `app/src/components/FavoritesSection.tsx` only renders select and remove controls. `App.tsx` does not pass tray add props to `FavoritesSection`. Runtime evidence: `0001-residual-head.json` shows zero tray add controls in `FavoritesSection`.

**Fix target**: Pass tray state and toggle handler into `FavoritesSection`, render a per-favorite tray add or remove button with the same disabled full-tray tooltip behavior used elsewhere.

**Resolution**: `FavoritesSection` now renders a `TrayButton` per favorite using the same shared tray state and toggle handler. Runtime recheck: the favorite tray button added and removed `PARACETAMOL-ADCO 500 MG 20 TABS.` with matching chip and pressed state. With 4 chips the other favorite button became disabled, reported the full-tray label, and showed the tooltip `Tray is full — remove one to add another`; clicking it left the 4 chips unchanged. Evidence: `0001-favorites-inspector-tray-remediation.json`, `0001-favorite-tray-add.png`, `0001-favorite-tray-disabled-tooltip.json`, `0001-favorite-tray-disabled-tooltip.png`.

### 0001 AC-9: narrow comparison drawer must leave the workbench fully usable

**Status**: Closed

**Requirement**: Below 1280 px the comparison view opens as a bottom drawer overlay that leaves the two-panel workbench fully usable underneath.

**Observed**: `app/src/components/ComparisonDrawer.tsx` renders a default modal drawer with `DrawerBackdrop` covering the full viewport. Hit testing at 1184x791 returned `.drawer-backdrop` as the top element across the viewport. Real mouse clicks on the workbench close the drawer without activating the underlying control. Runtime evidence: `0001-drawer-usability.json`, `0001-drawer-narrow-hit-test.png`, and `0001-drawer-after-row-click.png`.

**Fix target**: Make the drawer non-modal so the workbench stays interactive while the drawer is open, keep an explicit close control, and verify real clicks pass through to underlying rows and tabs.

**Resolution**: The drawer now uses `modal={false}` and `closeOnOutsidePress={false}` with no backdrop. Runtime recheck at 1184x791: the drawer opened with no backdrop element, hit testing above the drawer returned result rows and inspector tabs, real mouse clicks selected the row and switched the tab while the drawer stayed open, and the close control closed it. Evidence: `0001-drawer-usability-remediation.json`, `0001-drawer-narrow-hit-test-remediation.png`, `0001-drawer-after-row-tab-click-remediation.png`.

## 0002 Persistent cache, prefetch, and offline history

### 0002 AC-1: previously run cached search restores with a stale badge and background refetch

**Status**: Closed

**Requirement**: On app open, the last cached result for each previously run search query is shown immediately without a network request, with a stale badge until a background refetch completes.

**Observed**: `SearchContext` restores only `recent[0]` into plain reducer state. The restored output is not backed by a live `useQuery` observer, so no stale badge is rendered and no background refetch runs for the visible search. Runtime evidence: `0002-0003-cold-open-offline.json` and `0002-0003-aged-cache-settled.json`.

**Fix target**: Drive visible search output from the query cache so cached output restores immediately, shows the stale badge, and triggers a background refetch that clears the badge on success.

**Resolution**: The active search is now a live `useQuery` observer in `SearchContext`. On cold open the newest recent entry with cached output renders immediately, shows the results stale badge, and the background refetch clears the badge on success. Runtime recheck online: cached `paracetamol` rows with `Stale · 3h ago` rendered at 982 ms while the search IPC call was still running, fresh rows without the badge rendered at 1836 ms, and the persisted search `dataUpdatedAt` moved from 1798207152178 to 1798219074453. Offline recheck against a mocked upstream: cached 10 rows with `Stale · 3h ago` rendered at 962 ms while the background search IPC call stayed pending and the mock upstream received retry attempts. Evidence: `0002-0003-cold-open-online-remediation.json`, `0002-0003-cold-open-online-stale-remediation.png`, `0002-0003-cold-open-online-fresh-remediation.png`, `0002-0003-cold-open-offline-remediation.json`, `0002-0003-cold-open-offline-stale-remediation.png`.

### 0002 AC-2: cache keys and store files follow the 0002 data model

**Status**: Closed

**Requirement**: Search results, drug details, similars, and alternatives are written to disk after each successful fetch, with keys following the 0002 identity formulas in the named store files.

**Observed**: The app persists a single TanStack Query blob in `superdrugeye-cache-query.json` under one store key, not the three typed files and key formulas from 0002. This overlaps with the 0003 AC-2 conflict below.

**Fix target**: Resolve the specification conflict first. If 0002 remains the contract, restore the three typed files and identity keys. If 0003 supersedes it, update the 0002 spec text so the acceptance criterion and observed behavior agree.

**Resolution**: The conflict was resolved in favor of the single TanStack Query blob already used at runtime. Spec 0002 AC-2 and spec 0003 AC-2 now name `superdrugeye-cache-query.json`, store key `superdrugeye.query.cache`, and the oRPC-generated query keys. Runtime recheck: the store file kept one outer key, `superdrugeye.query.cache`, and after the cold-open refetch plus selecting `PARACETAMOL 500MG 20 TAB. B.P.80(N/A)` the persisted cache updated all four route groups (`search` refetched, `get_details`, `get_similars`, and `get_alternatives` added with their oRPC keys). Evidence: `0002-0003-cold-open-online-remediation.json`, `0002-ac7-caps-remediation.json`.

### 0002 AC-5: retry countdown reflects each attempt and resets live

**Status**: Closed

**Requirement**: On an `UPSTREAM` error the notice shows a live countdown reflecting the actual retry backoff, resets on each retry attempt, and stops at `"Retrying..."` until the command resolves.

**Observed**: Rust retries internally (6 attempts, 800 ms backoff) and returns only the final `UPSTREAM` error. The frontend error notice starts a countdown only once the command has already failed, with no per-attempt reset. Runtime evidence: `0002-0003-upstream-error-countdown.json` shows the error at about 24 s after 6 attempts, showing `Retrying in 1 s...` then `Retrying...`, not a live per-attempt countdown.

**Fix target**: Either surface per-attempt retry progress from Rust or move retry orchestration into the frontend so the notice can display and reset the countdown on each attempt.

**Resolution**: Retries stay in the Rust transport as the single retry mechanism. The duplicate command-level loop was removed and `QueryClient` sets `retry: false`. The Rust transport emits `upstream-retry` events with the actual per-attempt delay, Tauri forwards them to the webview, and `useUpstreamRetry` plus `ErrorNotice` render the live countdown. Runtime recheck with `DRUGEYE_BASE_URL=http://127.0.0.1:9` and an uncached `amoxicillin` search recorded five retry periods, each restarting at the attempt delay and ending at `Retrying…`: 1s; 2s, 1s; 3s, 2s, 1s; 4s, 3s, 2s, 1s; 4s, 3s, 2s, 1s. The final error arrived at 24.4 s as a static notice reading `Gave up after 6 attempts` with no countdown and the retry button present. Spec text was updated to describe the event-only progress and remove the fallback timer claim. Evidence: `0002-ac5-retry-countdown-remediation.json`, `0002-ac5-retry-countdown-3s.png`, `0002-ac5-final-static-error.png`.

### 0002 AC-6: cache older than 24 hours is treated as stale and refetched on next access

**Status**: Closed

**Requirement**: Cache entries older than 24 hours are treated as stale and refetched on next access, not served as fresh.

**Observed**: With an aged 25 h cache, stale badges appear in Overview and Related and those queries refresh, but the visible search output stays stale with no stale badge and no search refetch. Runtime evidence: `0002-0003-aged-cache.json` and `0002-0003-aged-cache-settled.json`.

**Fix target**: Ensure search queries follow the same stale age check and background refetch path as the inspector tabs.

**Resolution**: Persist hydration keeps aged entries (`maxAge: Infinity`) and the 24 h `staleTime` marks them stale on access; search output now follows the same stale path as details and the related tabs. Mock aged 25 h run: `Stale · 1d ago` appeared in Results, Overview, Similars, and Alternatives, and the mock upstream received refetch requests for all four routes. Live online 25 h run: stale badges showed on cached Results, Overview, Similars, and Alternatives, then cleared as each refetch succeeded; persisted `dataUpdatedAt` moved forward for `search` (`paracetamol`), `get_details`, `get_similars`, and `get_alternatives` (gname 6307). Evidence: `0002-ac6-aged-cache-remediation.json`, `0002-ac6-aged-results-stale.png`, `0002-ac6-aged-similars-stale.png`, `0002-ac6-aged-alternatives-stale.png`, `0002-ac6-aged-online-remediation.json`, `0002-ac6-aged-online-stale.png`, `0002-ac6-aged-online-fresh.png`, `0002-ac6-aged-online-similars-stale.png`, `0002-ac6-aged-online-similars-fresh.png`, `0002-ac6-aged-online-alternatives-stale.png`, `0002-ac6-aged-online-alternatives-fresh.png`.

### 0002 AC-7: enforce disk cache caps and evict oldest entries

**Status**: Closed

**Requirement**: The disk cache is capped at 50 search entries, 200 detail entries, and 200 gname list entries. The oldest entries by `fetched_at` are evicted when a cap is reached.

**Observed**: No eviction logic exists. `CACHE_MAX_SEARCH`, `CACHE_MAX_DETAILS`, and `CACHE_MAX_GNAME` are unused. A seeded 55-entry search cache retained all 55 entries plus a new one after relaunch. Runtime evidence: `0002-cap-test-55-searches.json`.

**Fix target**: Enforce per-type caps on cache writes, evicting oldest entries, and expose search, details, and gname counts consistently.

**Resolution**: `lib/cacheEviction.ts` now prunes the persisted TanStack Query cache on hydration and on every write: 50 search entries, 200 detail entries, and 200 gname entries combined across `get_similars` and `get_alternatives`, dropping the oldest by `dataUpdatedAt` and leaving other routes untouched. Runtime recheck with a seeded 55/205/205 cache: hydration reduced the blob to 50/200/200 and dropped `capsrch001`..`005`, `CAPDETAIL001`..`005`, and `capg001`..`005`. After a live `azithromycin` search the blob stayed at 50/200/200, evicted `capsrch006` and `CAPDETAIL006` as the next oldest, kept `runtime_info`, added the new detail record, and kept the single outer key. Unit check: `0002-cache-eviction-unit.json` confirmed baseline data is unchanged, synthetic over-cap data prunes to the caps, oldest entries drop, and malformed or empty blobs are left alone. Evidence: `0002-ac7-caps-remediation.json`, `0002-ac7-caps-after-search.png`, `0002-cache-eviction-unit.json`.

## 0003 TanStack Query state refactor

### 0003 AC-1: most recent cached search restores immediately with stale badge and background refetch

**Status**: Closed

**Requirement**: On app open, the most recent cached search result appears immediately from disk without a network round trip. A stale badge shows until the background refetch completes.

**Observed**: The most recent search is restored from disk in about 1 s on cold open, but the restored result has no stale badge and no background refetch because the search output is plain reducer state rather than a `useQuery` result. Runtime evidence: `0002-0003-cold-open-offline.json`.

**Fix target**: Same fix as 0002 AC-1 and 0002 AC-6: observe the active search query through TanStack Query with persisted cache hydration, stale badge, and background refetch.

**Resolution**: Fixed by the active search `useQuery` observer from 0002 AC-1: the newest cached recent search renders from disk immediately with a stale badge and refetches in the background. Online run: cached `paracetamol` results with `Stale · 3h ago` rendered at 982 ms while the refetch completed later, then fresh rows rendered at 1836 ms. Offline run: cached 10 rows with stale badge rendered at 962 ms while the search IPC call stayed pending. Evidence: `0002-0003-cold-open-online-remediation.json`, `0002-0003-cold-open-online-stale-remediation.png`, `0002-0003-cold-open-online-fresh-remediation.png`, `0002-0003-cold-open-offline-remediation.json`, `0002-0003-cold-open-offline-stale-remediation.png`.

### 0003 AC-2: persisted store files conflict between single blob and three files

**Status**: Closed (spec conflict resolved)

**Requirement**: 0003 AC-2 names the three spec 0002 files (`drugeye-cache-search.json`, `drugeye-cache-details.json`, `drugeye-cache-gname.json`). The 0003 design also describes a single serialized TanStack Query blob under `drugeye-cache-query.json` (now `superdrugeye-cache-query.json`), and the runtime follows the single blob.

**Observed**: Runtime writes one blob. Old three-file stores are orphaned. Acceptance criterion text and design disagree.

**Fix target**: Choose one storage format, update the losing spec text, and keep code and spec aligned.

**Resolution**: Adopted the single blob runtime format in both specs. Spec 0003 AC-2 and spec 0002 AC-2 now specify `superdrugeye-cache-query.json` with store key `superdrugeye.query.cache` and oRPC-generated query keys; the 0003 rationale records the replacement of the three typed files. Runtime recheck: the persisted file had one outer key only, with all four route groups written using their oRPC keys. Evidence: `0002-0003-cold-open-online-remediation.json`, `0002-ac7-caps-remediation.json`.

### 0003 AC-5: recent click instant restore conflicts with background refetch

**Status**: Closed (spec conflict resolved)

**Requirement**: 0003 AC-5 says clicking a recent search restores cached results instantly with no network request. The 0003 design and value sourcing say `handleRecent` seeds the cache and calls `refetchQueries` for background refresh.

**Observed**: Current code calls `refetchQueries` for cached recent clicks, but because there is no active observer no `search` IPC runs, so the background refresh never happens. Runtime evidence: `0002-0003-cold-open-offline.json` and `0003-fresh-restart-recent-click-hydration.json`.

**Fix target**: Decide whether AC-5 means no foreground blocking request or literally no network request, update the spec wording, and implement the chosen behavior consistently.

**Resolution**: Chosen behavior is instant cached render followed by a background refresh; spec 0003 AC-5 wording now matches. Runtime recheck: clicking cached `ibuprofen` in Recent showed 2 cached rows with `Stale · 3h ago` in the first rendered frame 36 ms after the click, with no skeleton, and the background `search` IPC call finished later and cleared the badge. Rapid clicks `paracetamol` then `ibuprofen` 60 ms apart: all 128 rendered frames after the last click showed `ibuprofen` with 2 rows and the first ibuprofen record selected, with no skeleton and no wrong-data frame; both background searches settled ok and the stale badge cleared. Evidence: `0003-ac5-recent-click-remediation.json`, `0003-ac5-recent-click-ibuprofen.png`, `0003-ac5-rapid-cached-stale.png`, `0003-ac5-rapid-last-wins.png`.

## Fix order

1. 0001 AC-3 absent favorite standalone inspector
2. 0001 AC-4 Favorites section tray add control
3. 0001 AC-9 non-modal comparison drawer
4. 0003 AC-1 and 0002 AC-1 / AC-6 TanStack Query search observer, stale badge, background refetch
5. 0003 AC-5 settle recent click behavior while fixing search observer
6. 0002 AC-5 per-attempt retry countdown
7. 0002 AC-7 cache caps and eviction
8. 0002 AC-2 and 0003 AC-2 settle storage format conflict and align spec text

## Rerun gates

- [x] `bun run typecheck` in `app`: passed (2026-12-25)
- [x] `cargo fmt --all -- --check` in `rust` and `app/src-tauri`: passed
- [x] `cargo clippy --all-targets -- -D warnings` in `rust` and `app/src-tauri`: passed
- [x] `cargo test` in `rust` (19 unit + 9 integration passed) and `app/src-tauri` (0 tests): passed
- [x] Targeted runtime checks for each closed item: passed; all evidence files are in `C:\Users\Work Pc\AppData\Local\Temp\opencode\verify-evidence\`
