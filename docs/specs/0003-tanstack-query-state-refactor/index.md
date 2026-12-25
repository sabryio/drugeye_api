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
  disk after each successful fetch in the single TanStack Query cache blob
  (`superdrugeye-cache-query.json`, store key `superdrugeye.query.cache`) using
  the oRPC-generated query keys.
- **AC-3** Selecting a record triggers background prefetch of its details, similars,
  and alternatives. Opening those inspector tabs renders without a loading skeleton
  when the prefetch has completed.
- **AC-4** Background prefetch and foreground search run concurrently without blocking
  each other. The Rust pool from spec 0002 remains in place.
- **AC-5** Clicking a recent search restores cached results instantly without waiting
  for a foreground network request, then refreshes in the background without showing a
  loading state. Rapid clicks between two recent searches never flash one item's data
  while the other is selected. The last clicked item always wins.
- **AC-6** `OverviewTab` and `RelatedTab` show a stale badge when serving data older
  than `CACHE_MAX_AGE_MS`. The badge disappears once fresh data arrives.
- **AC-7** While an upstream request is being retried, `ErrorNotice` (rendered through
  `RetryNotice`) shows a live retry countdown that resets on each retry attempt from
  Rust transport retry progress events (`upstream-retry`). The countdown shows
  `"Retrying…"` at 0 until the attempt resolves; the final `UPSTREAM` error notice
  shown after all attempts fail is static. Components read retry progress through
  `useUpstreamRetry` directly without it being threaded as a prop through `Inspector`.
- **AC-8** `Sidebar` reads runtime info directly without it being threaded as a prop
  through `App`.
- **AC-9** The custom cache layer (`useResource`, `useCachedResource`, `useDiskCache`,
  `lib/cache.ts`) is fully deleted. No dead code coexists with the new layer.

## Decision

**Chosen option**: Option 2: TanStack Query with oRPC bridge, plugin-store persister,
and React context slices for search and selection state.

## Feature design

**New modules**:

| Module                         | Responsibility                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rpc/orpc.ts`                  | `export const orpc = createRouterUtils(client)` - typed query keys and fetchers from the oRPC contract                                                             |
| `lib/queryClient.ts`           | `QueryClient` singleton with `staleTime: CACHE_MAX_AGE_MS`, `gcTime: Infinity`, `retry: false` (Rust owns retries), and the plugin-store persister wired           |
| `lib/persister.ts`             | Thin adapter over `@tauri-apps/plugin-store` satisfying the `AsyncStoragePersister` interface (`getItem` / `setItem` / `removeItem`) in `superdrugeye-cache-query.json` |
| `lib/cacheEviction.ts`         | `pruneCacheBlob` enforces the 50 search / 200 details / 200 gname caps on write and hydration, dropping oldest entries by `dataUpdatedAt`                          |
| `hooks/useUpstreamRetry.ts`    | Listens for Rust `upstream-retry` events and exposes live per-operation retry progress as `RetryProgress`                                                          |
| `context/SearchContext.tsx`    | Live `useQuery` search observer plus `selectedRecord`, `performSearch`, `handleRecent`, `handleSelect`; restores newest cached recent search and invalidates for background refetch |
| `context/InspectorContext.tsx` | `activeTab`, `setActiveTab` - extracted from `App`; provides `useInspectorTab()`, consumed by both `Sidebar` and `Inspector` without threading through `App`       |

**Changed modules**:

| Module             | Change                                                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`         | Wrap tree in `PersistQueryClientProvider` with the `queryClient` and persister; `maxAge: Infinity` keeps aged entries so the query-level stale check shows them and refetches them instead of discarding the blob                             |
| `App.tsx`          | Remove `runtime` prop threading, `useResource` for runtime, `searchCache` import, manual cache write, restore-on-mount effect, `handleRecent` race guard. Add `SearchProvider` and `InspectorProvider`. Shrinks to layout and global effects only |
| `OverviewTab.tsx`  | Use `useQuery(orpc.get_details.queryOptions(...))`, stale badge from `dataUpdatedAt` and `isStale`, and `useUpstreamRetry("get_details", isFetching)` for retry notices                                                                              |
| `RelatedTab.tsx`   | Use `useQuery(orpc.get_similars/alternatives.queryOptions(...))`, stale badges, and `useUpstreamRetry` for retry notices                                                                                                                           |
| `ImageTab.tsx`     | Use `useUpstreamRetry("get_image_info", isFetching)` for retry notices                                                                                                                                                                            |
| `ResultsPanel.tsx` | Render search output, stale badge, and retry notices from `useSearch()` and `useUpstreamRetry("search", isFetching)`                                                                                                                              |
| `ErrorNotice.tsx`  | Accept `retryProgress?: RetryProgress`; `RetryCountdown` recomputes remaining delay from `receivedAt + delayMs`; `RetryNotice` renders progress through `ErrorNotice`                                                                                |
| `Inspector.tsx`    | Remove `retryBackoffMs` prop; remove tab prop threading                                                                                                                                                                                           |
| `Sidebar.tsx`      | Remove `runtime` prop; call `useQuery(orpc.runtime_info.queryOptions())` directly                                                                                                                                                                 |

**Deleted modules**:

| Module                       | Reason                                |
| ---------------------------- | ------------------------------------- |
| `hooks/useResource.ts`       | Replaced by `useQuery`                |
| `hooks/useCachedResource.ts` | Replaced by `useQuery` with persister |
| `hooks/useDiskCache.ts`      | Replaced by `AsyncStoragePersister`   |
| `lib/cache.ts`               | Replaced by `QueryClient` persister   |

**Data flow after refactor**:

```
PersistQueryClientProvider (queryClient + persister)
  SearchProvider (live useQuery search observer, selectedRecord, performSearch, handleRecent)
    InspectorProvider (activeTab)
      App (layout, global effects, prefetch on selectedRecord)
        Sidebar  -- useQuery(orpc.runtime_info) directly
        ResultsPanel -- useSearch() + useUpstreamRetry("search")
        Inspector -- useInspectorTab() from context
          OverviewTab -- useQuery(orpc.get_details), useUpstreamRetry("get_details")
          RelatedTab  -- useQuery(orpc.get_similars/alternatives), useUpstreamRetry("get_similars"/"get_alternatives")
          ImageTab    -- useQuery(orpc.get_image_info), useUpstreamRetry("get_image_info")
```

**Cache key strategy**:

The oRPC bridge generates cache keys from the contract route name and the input object.
Cache keys are shaped like `[["search"], { input: { input: { term, button } }, type: "query" }]`.
The persister stores the full TanStack Query cache (all queries in one serialized blob)
under a single store key in `superdrugeye-cache-query.json` rather than separate
per-data-type files. This replaces the three separate store files from spec 0002
with one persisted blob; per-type caps are still enforced on write and hydration.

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

TanStack Query's query key model eliminates the race by design. Each recent click
dispatches `restore` in `SearchContext`, which synchronously sets `activeQuery` to the
clicked entry. The single active search `useQuery` observer switches to that entry's
query key; cached data renders immediately and any in-flight work for a previously
clicked key no longer matches the active key, so it is ignored. `handleRecent` calls
`queryClient.invalidateQueries({ queryKey })` so the active observer refetches in the
background without showing a loading state. The last click's key governs the visible
result.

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

`lib/persister.ts` wraps one `loadStore("superdrugeye-cache-query.json")` call and implements
those three methods over it, storing the serialized cache under a single store key
`"superdrugeye.query.cache"`.

**Value sourcing**:

| Action                           | Value produced / displayed | Source                                                                                                                               |
| -------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Cache restore on open            | search results             | `SearchContext` scans `recent` newest-first for the first key with `queryClient.getQueryData<SearchOutput>` and restores it           |
| Cache restore on open            | background refresh         | `queryClient.invalidateQueries({ queryKey })` marks the hydrated query stale; the live search `useQuery` observer refetches          |
| Active search state              | output, error, fetching    | `useQuery(orpc.search.queryOptions(...))` with `enabled: activeQuery !== null`                                                        |
| Stale badge visibility           | `isStale: boolean`         | `useQuery` `isStale && dataUpdatedAt > 0` (true while invalidated or older than `staleTime`)                                           |
| Stale badge label                | relative time text         | `formatRelativeTime(dataUpdatedAt)` from the `useQuery` result                                                                        |
| Search output on recent click    | search results             | `queryClient.getQueryData` for present/absent check, then `restore` dispatch; live `useQuery` reads the hydrated/cached entry         |
| Recent click background refresh  | fresh data                 | `queryClient.invalidateQueries({ queryKey })`; the active observer refetches in the background                                        |
| Retry countdown initial value    | seconds                    | `RetryProgress` from `upstream-retry` event (`attempt`, `maxAttempts`, `delayMs`, `receivedAt`) exposed by `useUpstreamRetry`         |
| Retry countdown tick             | live remaining time        | `setInterval` in `RetryCountdown` recomputes `receivedAt + delayMs - now`; shows `Retrying…` at 0                                      |
| Retry progress clearing          | hidden after fetch         | `useUpstreamRetry` clears the operation when `isFetching` is false or its consumer unmounts                                            |
| Retry ownership                  | retry attempts             | Rust HTTP transport (linear backoff up to `max_attempts`); `QueryClient` sets `retry: false` so TanStack Query does not retry commands |
| Prefetch on selection            | warm cache                 | `queryClient.prefetchQuery(orpc.get_details/get_similars/get_alternatives.queryOptions(...))`                                          |
| Eviction entries to drop         | over-cap entries           | `pruneCacheBlob` groups `clientState.queries` by route, sorts by `dataUpdatedAt`/`dehydratedAt` ascending, drops oldest over cap        |
| Persist hydration age limit      | cached entries kept        | `persistOptions.maxAge: Infinity`; per-query 24 h staleness is handled by `staleTime` and `isStale`                                    |

**Key invariants**:

- `QueryClient` is a singleton. One instance is created in `lib/queryClient.ts` and
  passed to `PersistQueryClientProvider`; `useQueryClient()` everywhere else.
- The persister writes the full cache on every mutation after running `pruneCacheBlob`
  (50 search / 200 details / 200 gname), and prunes hydrated data on read too.
- `staleTime` is `CACHE_MAX_AGE_MS`: entries older than 24 hours are stale and refetch
  on next access. Restored and recent-click search queries are also explicitly
  invalidated so cached output shows immediately with a stale badge while refetching in
  the background.
- `QueryClient` sets `retry: false`; the Rust transport owns retries and emits
  `upstream-retry` events for each scheduled attempt. The final error notice after the
  last attempt is static.
- `PersistQueryClientProvider` uses `maxAge: Infinity` so entries older than 24 hours
  hydrate, display as stale, and refetch instead of silently discarding the whole blob.
- `runtime_info` is fetched once and shared via TanStack Query deduplication; `Sidebar`
  consumes it directly for the live source card.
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
- Stale badge: age a cached search/details/similars `dataUpdatedAt` past 24 hours,
  reopen the app, and confirm the stale badge shows while the query refetches; the
  badge clears after fresh data arrives. Verifies **AC-6**.
- Retry countdown: point the app at an unreachable port and search. Confirm the retry
  notice shows a live countdown, resets on each of the 6 attempts, shows `Retrying…`
  at 0, and disappears into a static final error notice. Verifies **AC-7**.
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
   `superdrugeye-cache-query.json` and store key `"superdrugeye.query.cache"`, running
   `pruneCacheBlob` from `lib/cacheEviction.ts` on read and write.
   Satisfies **AC-1**, **AC-2** (persistence layer).

4. Create `lib/queryClient.ts`: `QueryClient` with `defaultOptions.queries.staleTime:
   CACHE_MAX_AGE_MS`, `gcTime: Infinity`, and `retry: false`. Wire persister via
   `createAsyncStoragePersister`. Satisfies **AC-1**, **AC-2**, **AC-6**, **AC-7**.

5. Update `main.tsx`: wrap tree in `PersistQueryClientProvider` (using `queryClient`,
   the persister from step 4, and `maxAge: Infinity`). Satisfies **AC-1**, **AC-2**,
   **AC-6**.

6. Create `context/SearchContext.tsx`: extract `activeQuery`, `selectedRecord`,
   `performSearch`, `handleRecent`, `handleSelect` from `App`. Drive visible search
   output from a live `useQuery(orpc.search.queryOptions(...))` observer enabled while
   an active query exists; on restore, pick the newest recent search with cached output
   and invalidate its key for background refetch. `handleRecent` reads cached output via
   `queryClient.getQueryData` and calls `queryClient.invalidateQueries({ queryKey })`.
   Satisfies **AC-1**, **AC-5**, **AC-6**.

7. Create `context/InspectorContext.tsx`: extract `activeTab` / `setActiveTab`.
   Update `Sidebar` and `Inspector` to consume it directly. Satisfies **AC-8**
   (removes the tab threading chain).

8. Replace `useResource` for `runtime_info` in `App` with
   `useQuery(orpc.runtime_info.queryOptions())`. Remove `runtime` prop from `Sidebar`
   and `Inspector`. Update `Sidebar` to call `useQuery(orpc.runtime_info.queryOptions())`
   directly. Satisfies **AC-8**.

9. Replace `useCachedResource` in `OverviewTab` with
   `useQuery(orpc.get_details.queryOptions({ input: { name } }))`. Add stale badge
   from `isStale` and `dataUpdatedAt`, and `useUpstreamRetry("get_details", isFetching)`
   for retry notices. Satisfies **AC-3**, **AC-6**, **AC-7**.

10. Replace `useCachedResource` in `RelatedTab` with
    `useQuery(orpc.get_similars/get_alternatives.queryOptions(...))`. Same stale badge
    treatment as step 9, with `useUpstreamRetry` for the matching operation.
    Satisfies **AC-3**, **AC-6**, **AC-7**.

11. Update `ImageTab` and `ResultsPanel` to use `useUpstreamRetry` for live retry
    notices instead of retry props; `ResultsPanel` also renders the search stale badge
    and `Retrying…` progress from `useSearch()` / `useUpstreamRetry("search")`.
    Satisfies **AC-1**, **AC-5**, **AC-7**.

12. Replace prefetch `useEffect` in `App` with
    `queryClient.prefetchQuery(orpc.get_details.queryOptions(...))` calls on
    `selectedRecord` change. Satisfies **AC-3**, **AC-4**.

13. Update `SearchContext.handleRecent` and the restore-on-open path: replace manual
    race guard and `searchCache` reads with `queryClient.getQueryData` to decide cached
    restoration and `queryClient.invalidateQueries({ queryKey })` for background
    refresh by the active observer. Satisfies **AC-1**, **AC-5**, **AC-6**.

14. Delete `hooks/useResource.ts`, `hooks/useCachedResource.ts`,
    `hooks/useDiskCache.ts`, `lib/cache.ts`. Verify no imports remain.
    Run `bun run typecheck`. Satisfies **AC-9**.

15. Run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
    `cargo test`, and `bun run typecheck`; confirm all pass. Satisfies all ACs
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
  (`superdrugeye-cache-query.json`) rather than three separate typed store files.
  The old three store files from spec 0002 are orphaned on disk after the first
  migration; they are harmless but not cleaned up automatically.
- `PersistQueryClientProvider` serializes and deserializes the full cache on
  hydration; for a large cache this is a one-time cost on app open.

**Neutral**:

- `RetryCountdown` in `ErrorNotice.tsx` now recomputes remaining time from Rust
  transport retry events (`RetryProgress` via `useUpstreamRetry`); final errors after
  all attempts fail render without a countdown.
- The Rust session pool and transport retry loop from spec 0002 remain in place.
- `CACHE_MAX_AGE_MS`, `CACHE_MAX_SEARCH`, `CACHE_MAX_DETAILS`, `CACHE_MAX_GNAME`
  constants remain in `lib/constants.ts`; the eviction helper in
  `lib/cacheEviction.ts` enforces the three entry caps on persister writes and
  hydration.

## Follow-up

- [ ] Clean up legacy typed cache files (`drugeye-cache-search.json`,
      `drugeye-cache-details.json`, `drugeye-cache-gname.json`) from previous
      pre-refactor app-data locations on first run after the migration.
- [ ] The `searchCache` write path in spec 0002 placed search output under
      `search:${term}:${button}` keys. After this refactor the query key is generated by
      the oRPC bridge from the contract input object. The old typed files use a
      different key format, so the first open after the migration treats the old cache
      as cold (old keys are not readable by the new query key format).

## Rationale

Reasoning and options: see `rationale.md`.

## Migration plan

**Strategy**: replace directly (no live production data at risk; this is a desktop app
with local-only storage. The user's search history in the legacy typed cache files will
not survive the key format change, so the first open after the migration is treated as
a cold start. This is acceptable: the cache is a convenience, not a source of truth).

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
