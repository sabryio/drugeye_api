# 0001. Favorites and multi-drug comparison

**Date**: 2025-07-14
**Status**: Accepted

## Summary

This feature lets users pin drug records as favorites (saved to disk, persistent across restarts)
and assemble up to four medicines into a comparison tray (session only) to view them side by side.
The comparison view is a third resizable panel on wide windows and a bottom drawer on narrow ones,
both powered by existing `DrugRecord` snapshots with no new Tauri commands. It turns the app from
a single-record inspector into a small decision workspace for choosing between medicines.

## Context

The app today shows one drug record at a time. A pharmacist or buyer comparing prices or ingredients
across several medicines must search, note a result, search again, and remember. There is no way to
bookmark a record or hold a working set. The feature addresses this gap entirely on the frontend:
all data needed for comparison is already in the `DrugRecord` type captured at search time, so no
new Rust commands or network calls are required. The only new infrastructure is disk persistence
via `@tauri-apps/plugin-store`, which writes a JSON file to the OS app data directory.

The existing workbench is two panels side by side (results list on the left, inspector on the right)
inside a plain `div.workbench`. The `@ui-sdk/react` package already ships `Resizable`,
`ResizablePanel`, and `ResizableHandle` (all marked `@stable`), so the layout upgrade to three
panels costs nothing beyond wiring them in.

## Requirements

**User stories**:

- As a user, I want to star a drug record so I can find it again without re-searching.
- As a user, I want to add medicines to a tray and open a comparison table so I can decide between
  them by price, ingredient, and manufacturer without switching views repeatedly.

**Acceptance criteria**:

- **AC-1**: A user can star any drug record from the results list or the inspector header. The star
  persists across app restarts (written to disk via `plugin-store`, key `superdrugeye.favorites`).
- **AC-2**: A user can unstar a favorite from the results list, the inspector header, or the
  Favorites section in the sidebar. The record is removed immediately from disk.
- **AC-3**: The sidebar shows a Favorites section listing all starred medicines by name and price,
  newest first. Clicking a favorite selects it in the results list if present in the current search
  output, or opens it in a standalone inspector view otherwise.
- **AC-4**: A user can add any drug record (from results list, inspector header, or Favorites
  section) to the comparison tray. The tray holds at most 4 medicines; the add button is disabled
  and shows a tooltip when the tray is full.
- **AC-5**: The comparison tray bar is visible at the bottom of the main area whenever the tray
  holds at least 1 medicine. It shows medicine name chips, a chip remove button per entry, and a
  "Compare" button (enabled only when tray has at least 2 entries). When tray reaches 0 entries the
  bar collapses.
- **AC-6**: Opening the comparison view shows the tray's medicines in aligned columns: name, price,
  generic name, category, manufacturer, and whether similars and alternatives are
  available (derived from `gname` presence, no live fetch).
- **AC-7**: A user can remove a medicine from the tray inside the comparison view. The tray bar and
  comparison view update immediately.
- **AC-8**: Tray state is session only; it clears on app close. Favorites are unaffected.
- **AC-9**: On windows at least 1280 px wide the comparison view opens as a third resizable panel
  alongside results and inspector (default split 25% / 35% / 40%). On windows narrower than 1280 px
  it opens as a bottom drawer overlay, leaving the two-panel workbench fully usable underneath. When
  the window is resized across the 1280 px threshold while the comparison is open, the view switches
  between panel and drawer without losing tray contents.

## Options considered

### Option 1: Third resizable panel only

Extend `div.workbench` with a `Resizable` group holding three `ResizablePanel`s. The comparison
panel renders conditionally when the tray has at least 2 items.

**Pros**:

- Keeps all content visible simultaneously; no context switch.
- `@ui-sdk/react` `Resizable` is already installed and stable.

**Cons**:

- Becomes cramped on windows narrower than roughly 1280 px.

### Option 2: Replace main panel (navigate to comparison view)

Swap the entire workbench for the comparison view when activated; a back button returns to the
normal layout.

**Pros**:

- Full width for the comparison table on any window size.

**Cons**:

- Loses sight of results and inspector while comparing; forces a navigation mental model onto what
  is essentially a contextual overlay.

### Option 3: Resizable panel on wide windows, bottom drawer on narrow (chosen)

Combine Options 1 and 2: `Resizable` three-panel layout above 1280 px, `@ui-sdk/react` drawer
overlay below that threshold.

**Pros**:

- Optimal on both wide and narrow windows.
- Keeps two-panel workbench always usable.
- Both `Resizable` and drawer primitives are already in `@ui-sdk/react`.

**Cons**:

- Two rendering paths to maintain (panel and drawer); modest extra complexity.

## Decision

**Chosen option**: Option 3: Resizable panel on wide windows, bottom drawer on narrow.

Wrap `div.workbench` in a `Resizable` group (horizontal orientation). Add a third `ResizablePanel`
for the comparison view, rendered only when the tray is active. Below 1280 px, render
`ComparisonDrawer` as an overlay instead. Favorites are stored with `@tauri-apps/plugin-store`.
Tray state lives in React only (`useComparisonTray`).

## Rationale

Option 1 alone fails on narrow windows, which is a real constraint for a Windows desktop app that
users may run in a split-screen arrangement. Option 2 discards the results and inspector context
the user is actively working with. Option 3 gives each window size its natural layout. The
implementation cost of the dual path is low because `@ui-sdk/react` already ships both the
`Resizable` primitive and a drawer component; no new dependencies are needed. `plugin-store` is the
only Tauri-native option for persistent key/value storage to the app data directory and is already
the community recommendation for this stack.

## Feature design

**Data model sketch**:

```
FavoriteRecord {
  record:     DrugRecord   // full snapshot at pin time (all fields optional except name)
  pinned_at:  string       // ISO-8601 timestamp, used for newest-first ordering
}

favorites: FavoriteRecord[]  // stored as JSON array at key "superdrugeye.favorites" via plugin-store
                              // identity key: recordKey(record) from lib/format.ts

TrayEntry {
  id:     string       // recordKey(record), used for deduplication and removal
  record: DrugRecord
}

tray: TrayEntry[]  // React state only, max length 4, cleared on app close
```

No schema migration. No Rust changes. No new Tauri commands.

**State transitions**:

```
Favorite: absent → starred (pinned_at set, written to disk) → absent (removed from disk)
Tray:     empty → 1..4 entries (bar visible) → 0 entries (bar collapses, cleared on close)
Comparison view: closed → open (panel or drawer, depending on window width) → closed
```

**API surface**:

No new Tauri commands. All data flows through existing `DrugRecord` snapshots.

New frontend hooks and components (see modules table below).

**Value sourcing**:

| Action                     | Value produced / displayed | Source                                                       |
| -------------------------- | -------------------------- | ------------------------------------------------------------ |
| Star record                | `record` snapshot          | `DrugRecord` from results or inspector at pin time           |
| Star record                | `pinned_at`                | `new Date().toISOString()` at pin time                       |
| Favorites list             | display order              | sort `pinned_at` descending (newest first)                   |
| Favorites list             | name, price                | `favorite.record.name`, `favorite.record.price`              |
| Comparison column          | name                       | `trayEntry.record.name`                                      |
| Comparison column          | price                      | `trayEntry.record.price`                                     |
| Comparison column          | generic                    | `trayEntry.record.generic`                                   |
| Comparison column          | category                   | `trayEntry.record.category`                                  |
| Comparison column          | manufacturer               | `trayEntry.record.manufacturer`                              |
| Comparison column          | similars available         | `trayEntry.record.gname !== undefined`                       |
| Comparison column          | alternatives available     | `trayEntry.record.gname !== undefined`                       |
| Tray deduplication         | identity key               | `recordKey(record)` from `lib/format.ts`                     |
| Stale data label           | last pinned time           | `favorite.pinned_at`, formatted with `lib/format.ts` helpers |
| plugin-store read failure  | fallback                   | empty `FavoriteRecord[]`, error notice in sidebar            |
| plugin-store parse failure | fallback                   | empty `FavoriteRecord[]`, console error                      |

**Key invariants**:

- `tray.length <= 4` enforced in `useComparisonTray.addToTray`; add is a no-op when full.
- No duplicate tray entries: `addToTray` checks `recordKey` before inserting.
- No duplicate favorites: `useFavorites.add` checks `recordKey` before inserting.
- Comparison view is only openable when `tray.length >= 2`; the "Compare" button is disabled otherwise.
- `plugin-store` write failures are caught and surfaced as non-blocking notices; they never crash the app.
- Missing optional fields in a stored `FavoriteRecord` render as "—" in the comparison table.

**Security model**:

Data is local only. No network calls, no user accounts, no cross-process sharing. `plugin-store`
writes to `%APPDATA%\com.superdrugeye.desktop\` on Windows, isolated to the current OS user. No compliance
scope applies.

**Configuration required**:

None. `@tauri-apps/plugin-store` is added as a dependency; it reads no environment variables.
The store key `superdrugeye.favorites` is a constant in `lib/constants.ts`.

**New modules**:

| Module                            | Responsibility                                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hooks/useFavorites.ts`           | Load and persist favorites via `plugin-store`. Exposes `favorites`, `add(record)`, `remove(record)`, `isFavorite(record)`. Catches store errors and returns empty list as fallback.             |
| `hooks/useComparisonTray.ts`      | Session tray state in React. Exposes `tray`, `addToTray(record)`, `removeFromTray(record)`, `clearTray()`, `isFull`. Max 4 entries, deduplication by `recordKey`.                               |
| `components/FavoritesSection.tsx` | Sidebar section. Lists favorites newest first. Star/unstar button. Click navigates or opens standalone inspector. Shows error notice on store failure.                                          |
| `components/ComparisonTray.tsx`   | Bottom bar in main area. Visible when `tray.length >= 1`. Medicine name chips with per-chip remove. "Compare" button enabled at `tray.length >= 2`. "Add one more to compare" hint at length 1. |
| `components/ComparisonPanel.tsx`  | Third `ResizablePanel` for windows >= 1280 px. Renders aligned column table. Receives `tray` as prop.                                                                                           |
| `components/ComparisonDrawer.tsx` | Bottom drawer overlay for windows < 1280 px. Same column table. Opens from "Compare" button in `ComparisonTray`.                                                                                |

**Workbench layout change**:

Replace `<div className="workbench">` in `App.tsx` with:

```tsx
<Resizable orientation="horizontal" className="workbench">
  <ResizablePanel defaultSize={comparisonOpen ? 25 : 50}>
    <ResultsPanel ... />
  </ResizablePanel>
  <ResizableHandle />
  <ResizablePanel defaultSize={comparisonOpen ? 35 : 50}>
    <Inspector ... />
  </ResizablePanel>
  {comparisonOpen && isWide && (
    <>
      <ResizableHandle />
      <ResizablePanel defaultSize={40}>
        <ComparisonPanel tray={tray} onRemove={removeFromTray} />
      </ResizablePanel>
    </>
  )}
</Resizable>
{comparisonOpen && !isWide && (
  <ComparisonDrawer tray={tray} onRemove={removeFromTray} onClose={closeComparison} />
)}
```

`isWide` is derived from a `useWindowSize` hook reading `window.innerWidth >= 1280`, updated on
resize. `comparisonOpen` is a `boolean` state variable in `App.tsx`, set to `true` by the
"Compare" button click in `ComparisonTray` and set to `false` by the close button in
`ComparisonDrawer` or by the user emptying the tray. It does not auto-open: the user must click
"Compare" even when the tray has 2 entries. The "Compare" button is disabled when
`tray.length < 2`.

**Critical test scenarios**:

- Happy path (star and persist): star a record, close and reopen the app, confirm it appears in
  Favorites, verifies **AC-1**.
- Happy path (compare): add 2 records to tray, click "Compare" on a wide window, confirm all six
  columns render with correct values from the `DrugRecord` snapshots, verifies **AC-6**.
- Responsive switch: open comparison on a wide window, resize below 1280 px, confirm drawer
  appears and panel disappears without losing tray contents, verifies **AC-9**.
- Tray cap: add 4 records, confirm the add button is disabled and shows a tooltip on a 5th attempt,
  verifies **AC-4**.
- Duplicate guard: add the same record twice, confirm tray length is 1, verifies **AC-4**.
- Store failure: mock `plugin-store` to throw on load, confirm favorites falls back to empty list
  and a non-blocking notice appears in the sidebar, verifies **AC-1** (failure path).
- Stale field rendering: store a `FavoriteRecord` with `generic: undefined`, open comparison,
  confirm the generic column shows "—" not an error, verifies **AC-6** (missing field handling).
- Unstar: star a record, unstar it from the results list, confirm it is removed from sidebar and
  disk, verifies **AC-2**.
- Tray bar collapse: remove all entries from the tray, confirm the bar disappears, verifies **AC-5**.
- Standalone inspect: star a record, start a new search with different results, click the favorite
  in the sidebar, confirm the inspector shows that record, verifies **AC-3**.

## Build plan

1. Install `@tauri-apps/plugin-store` and register it in `src-tauri/src/lib.rs`; add the store
   permission to `capabilities/default.json`. satisfies **AC-1** (prerequisite).
2. Add `FAVORITES_STORE_KEY = "superdrugeye.favorites"` to `lib/constants.ts`. satisfies **AC-1**.
3. Implement `hooks/useFavorites.ts`: load from store on mount, expose `favorites`, `add`,
   `remove`, `isFavorite`; catch and surface store errors. satisfies **AC-1**, **AC-2**.
4. Implement `components/FavoritesSection.tsx` and wire into `Sidebar.tsx`; star/unstar buttons,
   newest-first list, click-to-select behavior, error notice on store failure.
   satisfies **AC-2**, **AC-3**.
5. Add star button to `ResultsPanel` rows and `Inspector` header; reads `isFavorite`, calls `add`
   or `remove`. satisfies **AC-1**, **AC-2**.
6. Implement `hooks/useComparisonTray.ts`: session tray state, `addToTray`, `removeFromTray`,
   `clearTray`, `isFull`, deduplication by `recordKey`. satisfies **AC-4**, **AC-7**, **AC-8**.
7. Implement `components/ComparisonTray.tsx`: bottom bar, name chips with remove, "Compare" button,
   "Add one more" hint, collapse when empty. satisfies **AC-4**, **AC-5**, **AC-7**.
8. Add `useWindowSize` hook (or inline `window.innerWidth` listener) to `App.tsx`; derive `isWide`
   boolean. satisfies **AC-9** (prerequisite).
9. Replace `div.workbench` in `App.tsx` with `Resizable` group; add third `ResizablePanel` for
   `ComparisonPanel` on wide windows, default split 25/35/40. satisfies **AC-9**.
10. Implement `components/ComparisonPanel.tsx`: aligned column table from `tray` prop, "—" for
    missing fields, remove button per column. satisfies **AC-6**, **AC-7**.
11. Implement `components/ComparisonDrawer.tsx`: bottom drawer overlay for narrow windows, same
    column table, close button. satisfies **AC-6**, **AC-7**, **AC-9**.
12. Wire `comparisonOpen` state and "Compare" button click in `App.tsx`; handle threshold crossing
    during resize (switch panel/drawer, preserve tray). satisfies **AC-5**, **AC-9**.
13. Style all new components with Fluent tokens from `styles.css`; ensure star icons, tray chips,
    comparison table, and drawer follow the existing light/dark theme. satisfies all ACs (visual).

## Consequences

**Positive**:

- Users can bookmark medicines and return to them without re-searching.
- Side-by-side price and ingredient comparison removes the main friction in multi-drug decisions.
- No new Rust commands, no backend changes, no new external services.
- The `Resizable` layout improvement benefits the existing two-panel view as a free side effect.

**Negative / tradeoffs**:

- `plugin-store` adds one new Tauri plugin dependency and a capability permission entry.
- Two rendering paths (panel vs drawer) mean comparison view changes must be applied in two
  components (`ComparisonPanel` and `ComparisonDrawer`).
- Favorited records are snapshots: price shown may be stale if the catalog changes. The `pinned_at`
  timestamp is displayed to signal this, but there is no auto-refresh mechanism.

**Neutral**:

- `App.tsx` gains `useFavorites`, `useComparisonTray`, and `isWide` state; it was already the
  composition root, so this is a continuation of the existing pattern.
- The `Resizable` wrapper replaces `div.workbench` and may require minor CSS updates to
  `styles.css` for the handle styling.

## Follow-up

- [ ] Consider adding a "Refresh favorite" action (re-fetch the record from the live catalog) in a
      later iteration, once the persistent cache enhancement (future enhancements: persistent cache and
      prefetch) is implemented.
- [ ] The `useWindowSize` hook introduced here will also be needed by the resizable panel layout
      enhancement (a separate future item); extract it to `hooks/useWindowSize.ts` from the start
      rather than inlining it in `App.tsx`.
- [ ] Decide maximum favorites list size and add a warning or cap in a later iteration if real
      usage shows lists growing impractically large.
