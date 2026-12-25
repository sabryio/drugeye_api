# 0002. Persistent cache, prefetch, and offline history

**Date**: 2025-07-14
**Status**: In Progress

## Summary

This feature adds a disk-backed cache (via `@tauri-apps/plugin-store`) so search
results, drug details, and gname lists survive app restarts and open instantly on
the next session. Selecting a record triggers background prefetch of its details,
similars, and alternatives so tab switches feel instant. The Rust `AppState` gains
a small session pool (3 clients) so prefetch requests no longer block foreground
searches. Stale data is shown immediately with a badge while a background re-fetch
runs, and upstream retry errors show a live countdown instead of a static message.

## Context

The app currently fetches everything live and caches nothing to disk. Every session
starts cold: the user must re-run searches, and each inspector tab triggers a new
network request even for records they viewed minutes ago. The `useResource` hook
caches in memory for the lifetime of the React tree, but that cache is lost on
close. For a catalog that changes at most daily, this is unnecessary latency.

The second blocker is the single `Mutex<Option<DrugEyeClient>>` in `AppState`:
all Tauri commands are serialized through one client. Background prefetch would
queue behind a foreground search, defeating the purpose. A small pool of 3
independent clients removes this bottleneck with no new crates.

`@tauri-apps/plugin-store` is already installed and permitted (added in spec 0001).
The `useResource` hook and the existing `api.*` wrappers provide the fetch layer;
this feature adds persistence and prefetch on top of them.

## Requirements

**User stories**:

- As a user, I want previous search results to appear immediately when I reopen the
  app, so I can keep working without waiting for a network round trip.
- As a user, I want inspector tabs to load instantly after I select a record,
  because the app has already fetched them in the background.
- As a user, I want to know when displayed data may be outdated, so I can choose
  to re-fetch if needed.
- As a user, I want clearer feedback when a request is retrying, so I am not left
  staring at a static error message.

**Acceptance criteria**:

- **AC-1** — On app open, the most recent cached search result is shown
  immediately in the results panel without waiting for a network request. A
  stale badge is visible until the background re-fetch completes.
- **AC-2** — Search results, drug details, similars, and alternatives are written
  to disk after each successful fetch. They live in the single persisted TanStack
  Query cache blob (`superdrugeye-cache-query.json`, store key
  `superdrugeye.query.cache`), keyed by the oRPC-generated query key for each
  route and input.
- **AC-3** — When a record is selected, the app pre-fetches its details, similars,
  and alternatives in the background. When the user opens those tabs, the data
  renders without a loading state.
- **AC-4** — Background prefetch requests do not block or delay foreground
  searches. A search triggered while a prefetch is running completes at normal
  speed.
- **AC-5** - While an `UPSTREAM` request is being retried, the error notice shows a
  live countdown ("Retrying in 3 s…") that reflects the actual retry backoff, rather
  than a static message. Per-attempt retry progress emitted by the Rust transport
  resets the countdown on each retry attempt, stopping at 0 with "Retrying…"
  until the next attempt resolves. After the final attempt fails, the command
  resolves to a static error notice with no active countdown.
- **AC-6** — Cache entries older than 24 hours are treated as stale and
  re-fetched on next access, not served as fresh.
- **AC-7** — The disk cache is capped at 50 search entries, 200 detail entries,
  and 200 gname list entries. The oldest entries by last-fetch timestamp
  (`dataUpdatedAt`) are evicted when a cap is reached.

## Options considered

### Option 1: In-memory prefetch only (no disk cache)

Keep the existing `useResource` in-memory cache; add prefetch on record selection.
No new storage, no pool needed (prefetch still serializes).

**Pros**:

- No new persistence complexity.

**Cons**:

- Cache lost on every close; cold-start latency unchanged.
- Prefetch still queues behind foreground requests without the pool.

### Option 2: Disk cache via `plugin-store`, no session pool

Add disk persistence but keep the single mutex client. Prefetch is disk-read-only
(serve what is cached, do not trigger background re-fetches while a search is
active).

**Pros**:

- No Rust changes.

**Cons**:

- Prefetch cannot run in parallel with searches; AC-4 not satisfiable.
- Background re-fetch while showing stale data would still serialize.

### Option 3: Disk cache + session pool (chosen)

Disk-backed cache via `plugin-store` plus a `Mutex<Vec<DrugEyeClient>>` pool of 3
clients in Rust. Prefetch runs concurrently with foreground searches.

**Pros**:

- Satisfies all acceptance criteria including AC-4.
- No new crates; standard library mutex and Vec.
- `plugin-store` already installed; no new dependency.

**Cons**:

- Requires a Rust change to `AppState` and initialization in `lib.rs`.
- Two rendering paths in tabs (cached instant render vs. loading skeleton) add
  modest UI complexity.

## Decision

**Chosen option**: Option 3: disk cache via `plugin-store` plus a session pool of
3 `DrugEyeClient` instances in Rust.

## Rationale

Option 1 solves nothing about cold-start latency, which is the primary user pain.
Option 2 avoids the Rust change but cannot satisfy AC-4 — a background re-fetch
while stale data is shown would still queue behind any active foreground request,
making the stale-while-revalidate pattern unreliable. The Rust change is small
(replace one type, update initialization) and self-contained in `commands.rs` and
`lib.rs`. The `plugin-store` dependency is already paid for by spec 0001, so the
only new cost is the frontend cache layer.

## Feature design

**Data model:**

The cache is the persisted TanStack Query client state introduced by spec 0003,
written by the plugin-store persister as one serialized blob:

```
Store file (in Tauri app data dir):
  "superdrugeye-cache-query.json" -> { "superdrugeye.query.cache": "<serialized PersistQueryClient blob>" }

Persisted blob:
  {
    buster: string,
    timestamp: number,
    clientState: {
      mutations: [...],
      queries: [{
        queryKey: [path, { input?, type: "query" }],
        state: { data, dataUpdatedAt, status, ... },
        dehydratedAt: number
      }]
    }
  }
```

**Cache query keys (oRPC-generated):**

| Data type    | Route             | Query key shape                                         |
| ------------ | ----------------- | ------------------------------------------------------- |
| Search       | `search`          | `[["search"], { input: { input: { term, button } }, type: "query" }]` |
| Details      | `get_details`     | `[["get_details"], { input: { input: { name } }, type: "query" }]` |
| Similars     | `get_similars`    | `[["get_similars"], { input: { input: { gname } }, type: "query" }]` |
| Alternatives | `get_alternatives`| `[["get_alternatives"], { input: { input: { gname } }, type: "query" }]` |

Implementation note: spec 0003 replaced the custom cache hooks described below
with TanStack Query. The behavior in the acceptance criteria is unchanged, and
the single-blob store above with its per-type eviction (`lib/cacheEviction.ts`) is
the authoritative persistence model.

**Cache constants (in `lib/constants.ts`):**

```ts
CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
CACHE_MAX_SEARCH = 50;
CACHE_MAX_DETAILS = 200;
CACHE_MAX_GNAME = 200;
```

**Rust session pool (replaces current `AppState`):**

```rust
pub struct AppState {
    pool: Mutex<Vec<DrugEyeClient>>,
    retry_observer: RetryObserver,
}

impl AppState {
    pub fn new(size: usize, retry_observer: RetryObserver) -> Self {
        Self {
            pool: Mutex::new(Vec::with_capacity(size)),
            retry_observer,
        }
    }
}

// Command acquire/release pattern:
// 1. Lock mutex, pop last client; if the pool is empty, create one with
//    DrugEyeClient::new_with_retry_observer(retry_observer).
// 2. Drop mutex guard.
// 3. Run HTTP work with the client.
// 4. Lock mutex, push client back when the pool is below capacity.
```

**New frontend modules:**

| Module                       | Responsibility                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hooks/useDiskCache.ts`      | Superseded by spec 0003 (persister plus `lib/cacheEviction.ts`). Original responsibility: typed read/write/evict over `plugin-store`, age check on `get`, count eviction on `set`. |
| `hooks/useCachedResource.ts` | Superseded by spec 0003 (`useQuery`). Original responsibility: serve stale disk data immediately, background re-fetch, `isStale` and `fetchedAt`. |

**Changes to existing modules:**

| Module            | Change                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `App.tsx`         | `useEffect` on `selectedRecord`: prefetch `get_details`, `get_similars`, `get_alternatives` via `queryClient.prefetchQuery(orpc.*.queryOptions(...))`; no UI update from prefetch |
| `OverviewTab.tsx` | `useQuery(orpc.get_details...)`; stale badge from `isStale` and `dataUpdatedAt`                                                                                                                  |
| `RelatedTab.tsx`  | `useQuery(orpc.get_similars/get_alternatives...)`; same stale badge treatment                                                                                                                    |
| `ErrorNotice.tsx` | Accept `retryProgress?: RetryProgress` from `useUpstreamRetry`; render a live per-attempt countdown when present                                                                                 |
| `hooks/useUpstreamRetry.ts` | Listen for `upstream-retry` events and expose live per-operation retry progress (`attempt`, `maxAttempts`, `delayMs`, `receivedAt`)                                                    |
| `commands.rs`     | Replace `Mutex<Option<DrugEyeClient>>` with `Mutex<Vec<DrugEyeClient>>` plus shared `RetryObserver`; acquire/run/release per command; no command-level retries                              |
| `lib.rs`          | Initialize `AppState::new(3, retry_observer)` and emit `upstream-retry` events from the transport observer                                                                                       |
| `dto.rs`          | Add `retry_backoff_ms: u64` to `RuntimeInfoDto`; populate from `config.retry_backoff.as_millis()`                                                                                                |
| `rpc/contract.ts` | Add `retry_backoff_ms: z.number().int().nonnegative()` to `runtimeInfoSchema` and `RuntimeInfo` type                                                                                             |

**Value sourcing:**

| Action              | Value produced / displayed | Source                                                                                                                   |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Cache read on mount | `data`                     | TanStack Query hydrated entry from the persisted blob for the query key                                                  |
| Cache read on mount | `dataUpdatedAt`            | Hydrated query state timestamp (`state.dataUpdatedAt`)                                                                   |
| Cache read on mount | `isStale`                  | `useQuery` `isStale` (true while invalidated or older than `CACHE_MAX_AGE_MS`)                                           |
| Cache write         | `dataUpdatedAt`            | TanStack Query timestamp written after each successful fetch                                                             |
| Cache write         | `queryKey`                 | oRPC-generated query key (route path + serialized input)                                                                 |
| Eviction            | entries to drop            | group `clientState.queries` by route; sort by `dataUpdatedAt`/`dehydratedAt` ascending; drop oldest until count ≤ cap    |
| Stale badge label   | text                       | `formatRelativeTime(dataUpdatedAt)` from `lib/format.ts`                                                                 |
| Retry countdown     | initial value              | Per-attempt retry event `delay_ms` from the Rust transport, exposed by `useUpstreamRetry`                                 |
| Retry countdown     | tick                       | Recompute remaining delay; show `Retrying…` at 0 until the command resolves                                              |
| Retry ownership     | retry attempts             | Rust HTTP transport (linear backoff, up to `max_attempts`); `QueryClient` sets `retry: false` to avoid a second retry loop |
| Pool acquire        | client                     | `pool.pop()` or `DrugEyeClient::new_with_retry_observer(retry_observer)` if the pool is empty                            |
| Pool release        | —                          | `pool.push(client)` after the command completes or errors when the pool is below capacity                             |

**Key invariants:**

- The persister always runs eviction before writing and on hydration, keeping each route category within its cap.
- Cached data stays visible with the stale badge while a background re-fetch runs; no loading skeleton replaces available data.
- The active search is a live `useQuery` observer. Restoring on open and clicking a recent search both invalidate the hydrated query key, so cached output renders immediately with a stale badge while the observer refetches in the background.
- Persist hydration keeps entries older than 24 hours (`maxAge: Infinity`) so the query-level age check shows them as stale and refetches them instead of silently discarding them.
- TanStack Query retries are disabled (`retry: false`); the Rust transport retry loop with its per-attempt progress events is the single retry mechanism.
- Pool `Mutex` is held only for the Vec operation (pop/push), never across the HTTP call.
- A `DrugEyeClient` returned to the pool after an error is safe: the client refreshes hidden fields on every POST.

**Security model:**

All cache data is local to the machine and OS user, written to
`%APPDATA%\com.superdrugeye.desktop\` by `plugin-store`. No compliance scope
applies.

**Configuration required:**

No new environment variables. The four cache constants live in `lib/constants.ts`
and are wired to the future settings page as a follow-up.

**Critical test scenarios:**

- Cold open with populated cache: search "paracetamol", close app, reopen, confirm
  results show immediately with stale badge, then update after re-fetch. **AC-1**, **AC-2**
- Prefetch timing: select a record, switch to Similars tab within 2 s, confirm no
  loading skeleton appears. **AC-3**
- Parallel fetch: start a search, immediately select a cached record (triggering
  prefetch), confirm search result arrives without extra delay. **AC-4**
- Retry countdown: disconnect network, search, confirm the countdown appears,
  resets on each retry attempt, and the final error notice is static. **AC-5**
- Staleness: age a cached entry's `dataUpdatedAt` past 24 hours, open the app, and
  confirm the entry is treated as stale and refetched. **AC-6**
- Eviction: seed more than 50 search, 200 detail, and 200 gname entries, open the
  app, and confirm only the caps remain with the oldest entries gone. **AC-7**

## Build plan (historical; superseded by spec 0003)

> Steps 2 through 8 record the original custom-hook implementation. Spec 0003
> replaced `useDiskCache` and `useCachedResource` with TanStack Query's persisted
> cache (`lib/persister.ts` plus `lib/cacheEviction.ts`), a live search `useQuery`
> observer, and Rust transport retry events consumed by `useUpstreamRetry`. The
> acceptance criteria and Feature design above are the current contract.

1. [x] Add cache constants to `lib/constants.ts` (`CACHE_MAX_AGE_MS`, `CACHE_MAX_SEARCH`,
       `CACHE_MAX_DETAILS`, `CACHE_MAX_GNAME`). satisfies **AC-6**, **AC-7** (prerequisite).
2. [x] Implement `hooks/useDiskCache.ts`: typed `get`/`set`/`invalidate` over
       `plugin-store`; age check on `get`; count eviction on `set`. satisfies **AC-2**,
       **AC-6**, **AC-7**.
3. [x] Implement `hooks/useCachedResource.ts`: serve stale disk data immediately,
       background re-fetch, `isStale` flag, `fetchedAt` timestamp. satisfies **AC-1**,
       **AC-2**, **AC-6**.
4. [x] Update `OverviewTab.tsx`: replace `useResource` with `useCachedResource`; add
       stale badge when `isStale` is true. satisfies **AC-1**.
5. [x] Update `RelatedTab.tsx`: same replacement. satisfies **AC-1**.
6. [x] Add prefetch `useEffect` in `App.tsx`: on `selectedRecord` change, imperatively
       call `api.getDetails`, `api.getSimilars`, `api.getAlternatives` and write each
       result to the disk cache via the `set` function from `useDiskCache`. The
       `useCachedResource` hooks in `OverviewTab` and `RelatedTab` then read from the
       warm cache on mount. satisfies **AC-3**.
7. [x] Update `ErrorNotice.tsx`: accept `retryBackoffMs` prop; render live countdown
       with `setInterval`. satisfies **AC-5**.
8. [x] Wire `retryBackoffMs` into `ErrorNotice` call sites in `ResultsPanel`,
       `OverviewTab`, `RelatedTab`, `ImageTab`. The value comes from a new
       `retry_backoff_ms` field added to `RuntimeInfoDto` and `runtime_info` command,
       mirroring the existing `timeout_ms` pattern. satisfies **AC-5**.
9. [x] Replace `Mutex<Option<DrugEyeClient>>` with `Mutex<Vec<DrugEyeClient>>` in
       `commands.rs`; update every command to use acquire/release pattern. satisfies **AC-4**.
10. [x] Update `AppState::new` in `lib.rs` to initialize pool of size 3. satisfies **AC-4**.
11. [x] Run `cargo clippy` and `bun run typecheck`; confirm both pass. satisfies all ACs
        (correctness gate).

## Consequences

**Positive**:

- Cold-start latency drops to near zero for returning users.
- Inspector tab switches feel instant after the first record selection.
- Foreground searches are no longer blocked by any background activity.
- Retry feedback is actionable rather than passive.

**Negative / tradeoffs**:

- Stale data may briefly mislead users if the catalog changed since the last
  session. The stale badge and 24-hour max age keep this window bounded.
- Two render paths per tab (instant from cache vs. loading skeleton for cache miss)
  add modest complexity to `OverviewTab` and `RelatedTab`.
- The Rust pool holds up to 3 open HTTP connections; each `DrugEyeClient` maintains
  an ASP.NET session cookie, so memory and connection overhead triples at peak.

**Neutral**:

- `useDiskCache` is superseded by spec 0003's TanStack Query persister; the
  per-type eviction constants remain reusable if a settings page exposes them.
- Cache constants in `lib/constants.ts` are ready for the settings page when that
  feature is built.

## Follow-up

- [ ] Wire `CACHE_MAX_AGE_MS`, `CACHE_MAX_SEARCH`, `CACHE_MAX_DETAILS`, and
      `CACHE_MAX_GNAME` into the settings page (future enhancement) so users can tune
      them without a rebuild.
- [ ] Add a "Clear cache" button to the settings page or sidebar source card for
      users who want to force a full re-fetch.
- [x] The retry countdown reflects live per-attempt progress: the Rust HTTP
      transport emits an `upstream-retry` event for each scheduled retry with the
      actual attempt, maximum attempts, and delay. The frontend listener resets the
      countdown per attempt from the event delay; no separate fallback timer is
      used. After the final failed attempt the command resolves to a static error
      notice with no countdown.

## Migration plan

**Strategy**: no migration needed.

The existing `Mutex<Option<DrugEyeClient>>` is replaced in place. No live data is
transformed. The single cache store file is new; absence is treated as a cache miss
on first open. Rolling back is a one-line revert to `Mutex<Option<DrugEyeClient>>` and
removing the new cache hooks.
