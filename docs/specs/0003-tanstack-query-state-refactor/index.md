# 0003. TanStack Query state refactor

**Date**: 2025-07-15
**Status**: In Progress

## Summary

The app currently uses three custom hooks (`useResource`, `useCachedResource`,
`useDiskCache`) that together reimplement in-memory deduplication, stale-while-revalidate
background refetch, and disk persistence. TanStack Query (already installed) covers all
of that natively, and the installed `@orpc/tanstack-query` bridge generates typed query
keys and fetch functions directly from the existing oRPC contract with no extra wiring.
This refactor replaces the custom layer with TanStack Query, extracts shared state into
small React contexts to kill the two main prop drilling chains, and deletes the superseded
code.

## Requirements

**User stories**:

- As a developer, I want a single cache layer so I do not maintain two overlapping
  systems (the custom hooks and an installed library that does the same job).
- As a developer, I want components to subscribe directly to the data they need so
  the top level `App` does not own and thread every piece of state.
- As a user, I want the same behavior as today: instant results on reopen, stale badge
  on cached data, background refetch, retry countdown on upstream errors, prefetch when
  I select a record, and no flash when I rapid click recent searches.

**Acceptance criteria**:

- **AC-1** On app open, the most recent cached search result appears immediately from
  disk without a network round trip. A stale badge shows until the background refetch
  completes.
- **AC-2** Search results, drug details, similars, and alternatives are persisted to
  disk after each successful fetch, using the same store files as spec 0002
  (`drugeye-cache-search.json`, `drugeye-cache-details.json`,
  `drugeye-cache-gname.json`).
- **AC-3** Selecting a record triggers background prefetch of its details, similars,
  and alternatives. Opening those inspector tabs renders without a loading skeleton
  when the prefetch has completed.
- **AC-4** Background prefetch and foreground search run concurrently without blocking
  each other. The Rust pool from spec 0002 remains in place.
- **AC-5** Clicking a recent search restores cached results instantly with no network
  request. Rapid clicks between two recent searches never flash one item's data while
  the other is selected. The last clicked item always wins.
- **AC-6** `OverviewTab` and `RelatedTab` show a stale badge when serving data older
  than `CACHE_MAX_AGE_MS`. The badge disappears once fresh data arrives.
- **AC-7** When an `UPSTREAM` error occurs, `ErrorNotice` shows a live retry countdown
  sourced from `runtime_info.retry_backoff_ms`. Components read this directly without
  it being threaded as a prop through `Inspector`.
- **AC-8** `Sidebar` reads runtime info directly without it being threaded as a prop
  through `App`.
- **AC-9** The custom cache layer (`useResource`, `useCachedResource`, `useDiskCache`,
  `lib/cache.ts`) is fully deleted. No dead code coexists with the new layer.

## Decision

**Chosen option**: Option 2: TanStack Query with oRPC bridge, plugin-store persister,
and React context slices for search and selection state.

## Feature design

**New modules**:

| Module                         | Responsibility                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rpc/orpc.ts`                  | `export const orpc = createRouterUtils(client)` — typed query keys and fetchers from the oRPC contract                                                       |
| `lib/queryClient.ts`           | `QueryClient` singleton with `staleTime: CACHE_MAX_AGE_MS`, `gcTime`, and the plugin-store persister wired                                                   |
| `lib/persister.ts`             | Thin adapter over `@tauri-apps/plugin-store` satisfying the `AsyncStoragePersister` interface (`getItem` / `setItem` / `removeItem`)                         |
| `context/SearchContext.tsx`    | `search` state, `selectedRecord`, `performSearch`, `handleRecent`, `handleSelect` — extracted from `App`; provides `useSearch()` and `useSelection()`        |
| `context/InspectorContext.tsx` | `activeTab`, `setActiveTab` — extracted from `App`; provides `useInspectorTab()`, consumed by both `Sidebar` and `Inspector` without threading through `App` |

**Changed modules**:

| Module             | Change                                                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`         | Wrap tree in `QueryClientProvider` (with `queryClient` from `lib/queryClient.ts`) and `PersistQueryClientProvider` (with the plugin-store persister)                                                                                              |
| `App.tsx`          | Remove `runtime` prop threading, `useResource` for runtime, `searchCache` import, manual cache write, restore-on-mount effect, `handleRecent` race guard. Add `SearchProvider` and `InspectorProvider`. Shrinks to layout and global effects only |
| `OverviewTab.tsx`  | Replace `useCachedResource` with `useQuery(orpc.get_details.queryOptions(...))`. Show stale badge from `dataUpdatedAt` and `isStale`                                                                                                              |
| `RelatedTab.tsx`   | Replace `useCachedResource` with `useQuery(orpc.get_similars.queryOptions(...))` and `useQuery(orpc.get_alternatives.queryOptions(...))`                                                                                                          |
| `Inspector.tsx`    | Remove `retryBackoffMs` prop; remove tab prop threading                                                                                                                                                                                           |
| `OverviewTab.tsx`  | Remove `retryBackoffMs` prop; read `runtime_info` directly via `useQuery(orpc.runtime_info.queryOptions())`                                                                                                                                       |
| `RelatedTab.tsx`   | Same                                                                                                                                                                                                                                              |
| `ImageTab.tsx`     | Same                                                                                                                                                                                                                                              |
| `ResultsPanel.tsx` | Same                                                                                                                                                                                                                                              |
| `Sidebar.tsx`      | Remove `runtime` prop; call `useQuery(orpc.runtime_info.queryOptions())` directly                                                                                                                                                                 |
| `App.tsx`          | Remove `runtime` prop passed to `Sidebar` and `Inspector`                                                                                                                                                                                         |

**Deleted modules**:

| Module                       | Reason                                |
| ---------------------------- | ------------------------------------- |
| `hooks/useResource.ts`       | Replaced by `useQuery`                |
| `hooks/useCachedResource.ts` | Replaced by `useQuery` with persister |
| `hooks/useDiskCache.ts`      | Replaced by `AsyncStoragePersister`   |
| `lib/cache.ts`               | Replaced by `QueryClient` persister   |

**Data flow after refactor**:

```
QueryClientProvider (queryClient + persister)
  PersistQueryClientProvider
    SearchProvider (search state, selectedRecord, performSearch, handleRecent)
      InspectorProvider (activeTab)
        App (layout, global effects, prefetch on selectedRecord)
          Sidebar  —— useQuery(orpc.runtime_info) directly
          ResultsPanel —— useQuery(orpc.runtime_info) for retryBackoffMs
          Inspector —— useInspectorTab() from context
            OverviewTab —— useQuery(orpc.get_details), useQuery(orpc.runtime_info)
            RelatedTab  —— useQuery(orpc.get_similars/alternatives), useQuery(orpc.runtime_info)
            ImageTab    —— useQuery(orpc.runtime_info)
```

**Cache key strategy**:

The oRPC bridge generates cache keys from the contract route name and the input object.
The same keys used in spec 0002 store files must map to these query keys so the persister
can round trip correctly. The persister stores the full TanStack Query cache (all queries
in one serialized blob) keyed by a single store key rather than separate per-data-type
files. This replaces the three separate store files from spec 0002 with a single
`drugeye-cache-query.json` store file.

**Stale badge**:

TanStack Query exposes `dataUpdatedAt: number` (the timestamp of the last successful
fetch) and `isStale: boolean` on every `useQuery` result. These replace the manual
`fetchedAt` and `isStale` from `useCachedResource`. Pass `dataUpdatedAt` to
`formatRelativeTime` for the badge label.

**Prefetch on record selection**:

Replace the manual fire-and-forget `useEffect` in `App.tsx` with
`queryClient.prefetchQuery(orpc.get_details.queryOptions(...))` calls. The `QueryClient`
instance is available via `useQueryClient()`.

**Race condition on rapid recent clicks**:

TanStack Query's query key model eliminates the race by design. Each recent click sets
`selectedRecord` in `SearchContext` (which updates immediately, synchronously) and
triggers `queryClient.setQueryData` to seed the cache from the stored entry if present,
then `refetchQueries` to background refresh. The last clicked item's key governs the
active query; stale responses from earlier clicks are ignored because their query keys no
longer match the current input.

**plugin-store persister contract**:

TanStack Query's `createAsyncStoragePersister` from `@tanstack/query-async-storage-persister`
expects an object satisfying:

```ts
interface AsyncStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
```

`lib/persister.ts` wraps one `loadStore("drugeye-cache-query.json")` call and implements
those three methods over it, storing the serialized cache under a single store key
`"drugeye.query.cache"`.

**Value sourcing**:

| Action                          | Value produced / displayed | Source                                                                                              |
| ------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------- |
| Cache restore on open           | search results             | TanStack Query hydrates from persisted store via `PersistQueryClientProvider`                       |
| Stale badge label               | relative time text         | `formatRelativeTime(dataUpdatedAt)` from `useQuery` result                                          |
| Stale badge visibility          | `isStale: boolean`         | `useQuery` result field, true when `Date.now() - dataUpdatedAt > staleTime`                         |
| Retry countdown initial value   | seconds                    | `Math.round(runtime_info.retry_backoff_ms / 1000)` via `useQuery(orpc.runtime_info.queryOptions())` |
| Retry countdown tick            | decrement                  | `setInterval` in `RetryCountdown` component (unchanged)                                             |
| Prefetch on selection           | warm cache                 | `queryClient.prefetchQuery(orpc.get_details/get_similars/get_alternatives.queryOptions(...))`       |
| Recent click instant restore    | search output              | `queryClient.getQueryData(orpc.search.queryOptions(...).queryKey)`                                  |
| Recent click background refresh | fresh data                 | `queryClient.refetchQueries({ queryKey })` after seeding                                            |

**Key invariants**:

- `QueryClient` is a singleton. One instance is created in `lib/queryClient.ts` and
  passed to `QueryClientProvider`; `useQueryClient()` everywhere else.
- The persister writes the full cache on every mutation. `staleTime` is set to
  `CACHE_MAX_AGE_MS` so queries served from the persisted cache are immediately stale
  and trigger a background refetch.
- `runtime_info` is fetched once and shared across all consumers via TanStack Query's
  deduplication. No component fetches it more than once per cache window.
- `InspectorContext` is the single source of truth for `activeTab`. `Sidebar` and
  `Inspector` both read from it; `App` does not own or thread the tab state.
- Prefetch calls are fire-and-forget (no `await`). They write into the cache; consumer
  queries read from it on mount.

**Security model**:

No change. All data is local to the machine (Tauri `%APPDATA%`). The persisted cache
blob is serialized JSON written by `plugin-store` to the same location as spec 0002.
No network requests change.

**Configuration required**:

No new environment variables. `CACHE_MAX_AGE_MS` from `lib/constants.ts` becomes the
`staleTime` for the `QueryClient`. `gcTime` (how long unused query data stays in memory)
set to `Infinity` since the persister handles the actual eviction budget.

**New dependencies**:

- `@tanstack/query-async-storage-persister` — provides `createAsyncStoragePersister`.
  Install: `bun add @tanstack/query-async-storage-persister`.
- `@tanstack/react-query-persist-client` — provides `PersistQueryClientProvider` and
  `persistQueryClient`. Install: `bun add @tanstack/react-query-persist-client`.

Both are first party TanStack packages that follow the same release cadence as
`@tanstack/react-query` (already installed at `^5.108.9`).

**Critical test scenarios**:

- Cold open: populate cache by running a search, close app, reopen. Confirm results
  appear immediately with stale badge, then update after background refetch. Verifies
  **AC-1**, **AC-2**.
- Inspector tabs: select a record, switch to Similars within 2 s. Confirm no loading
  skeleton. Verifies **AC-3**.
- Concurrent fetch: start a search while a prefetch is running. Confirm search
  completes without extra delay (Rust pool handles concurrency). Verifies **AC-4**.
- Rapid recent clicks: click ibuprofen then immediately paracetamol. Confirm
  paracetamol results show, ibuprofen never flashes. Verifies **AC-5**.
- Stale badge: set `CACHE_MAX_AGE_MS` to 1 ms in test, confirm badge shows.
  Verifies **AC-6**.
- Retry countdown: disconnect network, search. Confirm countdown ticks down and reads
  from `runtime_info.retry_backoff_ms`. Verifies **AC-7**.
- Sidebar runtime: confirm `Sidebar` renders runtime info without `runtime` prop on
  `App`. Verifies **AC-8**.
- Dead code: confirm `useResource.ts`, `useCachedResource.ts`, `useDiskCache.ts`, and
  `lib/cache.ts` do not exist after the build. Verifies **AC-9**.

## Build plan

1. Install `@tanstack/query-async-storage-persister` and
   `@tanstack/react-query-persist-client`. Satisfies **AC-2** (prerequisite).

2. Create `rpc/orpc.ts`: `export const orpc = createRouterUtils(client)`.
   Satisfies **AC-3**, **AC-7** (prerequisite for query consumers).

3. Create `lib/persister.ts`: thin `AsyncStorage` adapter over `plugin-store` using
   `drugeye-cache-query.json` and store key `"drugeye.query.cache"`.
   Satisfies **AC-1**, **AC-2** (persistence layer).

4. Create `lib/queryClient.ts`: `QueryClient` with `defaultOptions.queries.staleTime:
CACHE_MAX_AGE_MS` and `gcTime: Infinity`. Wire persister via
   `createAsyncStoragePersister`. Satisfies **AC-1**, **AC-2**, **AC-6**.

5. Update `main.tsx`: wrap tree in `PersistQueryClientProvider` (using `queryClient`
   and the persister from step 4). Satisfies **AC-1**, **AC-2**.

6. Create `context/SearchContext.tsx`: extract `search`, `selectedRecord`,
   `performSearch`, `handleRecent`, `handleSelect` from `App`. `handleRecent` reads
   from TanStack Query cache via `queryClient.getQueryData` / `refetchQueries` instead
   of `searchCache`. Satisfies **AC-5**.

7. Create `context/InspectorContext.tsx`: extract `activeTab` / `setActiveTab`.
   Update `Sidebar` and `Inspector` to consume it directly. Satisfies **AC-8**
   (removes the tab threading chain; a prerequisite for removing `retryBackoffMs`
   drilling too).

8. Replace `useResource` for `runtime_info` in `App` with
   `useQuery(orpc.runtime_info.queryOptions())`. Remove `runtime` prop from `Sidebar`
   and `Inspector`. Update `Sidebar` to call `useQuery(orpc.runtime_info.queryOptions())`
   directly. Satisfies **AC-7**, **AC-8**.

9. Replace `useCachedResource` in `OverviewTab` with
   `useQuery(orpc.get_details.queryOptions({ input: { name } }))`. Remove `retryBackoffMs`
   prop; source it from `useQuery(orpc.runtime_info.queryOptions())` directly in the
   component. Add stale badge from `isStale` and `dataUpdatedAt`. Satisfies **AC-3**,
   **AC-6**, **AC-7**.

10. Replace `useCachedResource` in `RelatedTab` with
    `useQuery(orpc.get_similars/get_alternatives.queryOptions(...))`. Same
    `retryBackoffMs` and stale badge treatment as step 9. Satisfies **AC-3**, **AC-6**,
    **AC-7**.

11. Update `ImageTab` and `ResultsPanel`: remove `retryBackoffMs` prop, source it
    directly from `useQuery(orpc.runtime_info.queryOptions())`.
    Satisfies **AC-7**.

12. Replace prefetch `useEffect` in `App` with
    `queryClient.prefetchQuery(orpc.get_details.queryOptions(...))` calls on
    `selectedRecord` change. Satisfies **AC-3**, **AC-4**.

13. Update `SearchContext.handleRecent`: replace manual race guard and `searchCache`
    reads with `queryClient.getQueryData` to serve cached data instantly, then
    `queryClient.refetchQueries` for background refresh. Satisfies **AC-5**.

14. Delete `hooks/useResource.ts`, `hooks/useCachedResource.ts`,
    `hooks/useDiskCache.ts`, `lib/cache.ts`. Verify no imports remain.
    Run `bun run typecheck`. Satisfies **AC-9**.

15. Run `cargo clippy` and `bun run typecheck`; confirm both pass. Satisfies all ACs
    (correctness gate).

## Consequences

**Positive**:

- Removes approximately 250 lines of custom cache and fetch logic.
- Deduplication, background refetch, stale-while-revalidate, persistence, and
  cache invalidation are handled by a maintained library.
- Components subscribe directly to the data they need; prop drilling chains for
  `runtime` and `retryBackoffMs` are eliminated.
- `App.tsx` shrinks to layout and coordination only.

**Negative / tradeoffs**:

- Two new first party TanStack packages added
  (`query-async-storage-persister`, `react-query-persist-client`).
- The persisted cache is now a single serialized blob
  (`drugeye-cache-query.json`) rather than three separate typed store files.
  The old three store files from spec 0002 are orphaned on disk after the first
  migration; they are harmless but not cleaned up automatically.
- `PersistQueryClientProvider` serializes and deserializes the full cache on
  hydration; for a large cache this is a one-time cost on app open.

**Neutral**:

- The `RetryCountdown` component in `ErrorNotice.tsx` is unchanged.
- The Rust session pool from spec 0002 is unchanged.
- `CACHE_MAX_AGE_MS`, `CACHE_MAX_SEARCH`, `CACHE_MAX_DETAILS`, `CACHE_MAX_GNAME`
  constants remain in `lib/constants.ts`; `CACHE_MAX_SEARCH/DETAILS/GNAME` are no
  longer used by the cache layer but can be removed in a follow up.

## Follow-up

- [ ] Remove `CACHE_MAX_SEARCH`, `CACHE_MAX_DETAILS`, `CACHE_MAX_GNAME` from
      `lib/constants.ts` once confirmed they are no longer referenced anywhere.
- [ ] Clean up the three orphaned spec 0002 store files
      (`drugeye-cache-search.json`, `drugeye-cache-details.json`,
      `drugeye-cache-gname.json`) from `%APPDATA%\com.drugeye.desktop\` on first
      run after the migration (or document that they can be deleted manually).
- [ ] The `searchCache` write path in spec 0002 placed search output under
      `search:${term}:${button}` keys. After this refactor the query key is generated by
      the oRPC bridge from the contract input object. Verify the two key shapes are
      compatible, or accept that the first open after the migration treats the cache as
      cold (old keys not readable by new query key format).

## Rationale

Reasoning and options: see `rationale.md`.

## Migration plan

**Strategy**: replace directly (no live production data at risk; this is a desktop app
with local-only storage. The user's search history in `drugeye-cache-*.json` will not
survive the key format change, so the first open after the migration is treated as a
cold start. This is acceptable: the cache is a convenience, not a source of truth).

**Phases**:

1. Install new packages, create `rpc/orpc.ts`, `lib/persister.ts`,
   `lib/queryClient.ts`, `main.tsx` provider wrap (steps 1 to 5). App still runs on
   the old layer; new layer is wired but not yet consumed.
2. Extract context slices (steps 6 to 7). Verify app compiles and behaves.
3. Replace fetch consumers one component at a time (steps 8 to 13). Typecheck after
   each step.
4. Delete old layer and typecheck clean (steps 14 to 15).

**Rollback**: revert steps 14 to 15 (restore deleted files from git). The new context
and query layer coexists safely with the old hooks until step 14 runs.

**Risks**: the oRPC query key format for `get_similars` and `get_alternatives` must
match what `prefetchQuery` and the tab's `useQuery` call produce identically, or
prefetch writes to a key the tab never reads. Verify by logging `queryKey` from both
call sites during development.
