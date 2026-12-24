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

- **AC-1** — On app open, the last cached result for each previously run search
  query is shown immediately in the results panel without a network request. A
  "stale" badge is visible until a background re-fetch completes.
- **AC-2** — Search results, drug details, similars, and alternatives are written
  to disk after each successful fetch. Cache keys follow the identity formula in
  the data model section.
- **AC-3** — When a record is selected, the app pre-fetches its details, similars,
  and alternatives in the background. When the user opens those tabs, the data
  renders without a loading state.
- **AC-4** — Background prefetch requests do not block or delay foreground
  searches. A search triggered while a prefetch is running completes at normal
  speed.
- **AC-5** — When an `UPSTREAM` error occurs, the error notice shows a live
  countdown ("Retrying in 3 s…") that reflects the actual retry backoff, rather
  than a static message. The countdown resets on each retry attempt and stops at 0
  with "Retrying…" until the command resolves.
- **AC-6** — Cache entries older than 24 hours are treated as stale and
  re-fetched on next access, not served as fresh.
- **AC-7** — The disk cache is capped at 50 search entries, 200 detail entries,
  and 200 gname list entries. The oldest entries by `fetched_at` are evicted when
  a cap is reached.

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

```
CacheEntry<T> {
  key:        string   // identity key
  data:       T        // full response payload
  fetched_at: string   // ISO-8601 timestamp
}

Store files (one per data type, in Tauri app data dir):
  "drugeye-cache-search.json"   → Record<string, CacheEntry<SearchOutput>>
  "drugeye-cache-details.json"  → Record<string, CacheEntry<DrugDetails>>
  "drugeye-cache-gname.json"    → Record<string, CacheEntry<GnameList>>
```

**Cache identity keys:**

| Data type    | Key formula                              |
| ------------ | ---------------------------------------- |
| Search       | `search:${term.toLowerCase()}:${button}` |
| Details      | `details:${name}`                        |
| Similars     | `gname:${gname}:geno`                    |
| Alternatives | `gname:${gname}:alto`                    |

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
}

impl AppState {
    pub fn new(size: usize) -> Self {
        Self { pool: Mutex::new(Vec::with_capacity(size)) }
    }
}

// Command acquire/release pattern (no new public API):
// 1. Lock mutex, pop last client (or create new one up to pool_size).
// 2. Drop mutex guard.
// 3. Run HTTP work with the client.
// 4. Lock mutex, push client back.
```

**New frontend modules:**

| Module                       | Responsibility                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hooks/useDiskCache.ts`      | Generic typed read/write/evict over `plugin-store`. Exposes `get<T>(key): CacheEntry<T> \| null`, `set<T>(key, data)`, `invalidate(key)`. Runs age check on `get`; runs count eviction on `set`.                                                             |
| `hooks/useCachedResource.ts` | Wraps `useDiskCache` and the existing `api.*` fetch pattern. Returns `{ data, status, fetchedAt, isStale, retry }`. On mount: reads disk and sets `isStale = true` if entry exists; triggers background re-fetch; marks `isStale = false` on fresh response. |

**Changes to existing modules:**

| Module            | Change                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `App.tsx`         | `useEffect` on `selectedRecord`: imperatively call `api.getDetails`, `api.getSimilars`, `api.getAlternatives` and write results to disk cache via `useDiskCache.set`; no UI update from prefetch |
| `OverviewTab.tsx` | Switch `useResource` → `useCachedResource`; show stale badge when `isStale`                                                                                                                      |
| `RelatedTab.tsx`  | Same switch                                                                                                                                                                                      |
| `ErrorNotice.tsx` | Accept `retryBackoffMs?: number`; render live countdown when present                                                                                                                             |
| `commands.rs`     | Replace `Mutex<Option<DrugEyeClient>>` with `Mutex<Vec<DrugEyeClient>>`; acquire/release pattern per command                                                                                     |
| `lib.rs`          | Initialize `AppState::new(3)`                                                                                                                                                                    |
| `dto.rs`          | Add `retry_backoff_ms: u64` to `RuntimeInfoDto`; populate from `config.retry_backoff.as_millis()`                                                                                                |
| `rpc/contract.ts` | Add `retry_backoff_ms: z.number().int().nonnegative()` to `runtimeInfoSchema` and `RuntimeInfo` type                                                                                             |

**Value sourcing:**

| Action              | Value produced / displayed | Source                                                                                                                   |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Cache read on mount | `data`                     | `plugin-store` entry for the key                                                                                         |
| Cache read on mount | `fetchedAt`                | `CacheEntry.fetched_at` parsed to `Date`                                                                                 |
| Cache read on mount | `isStale`                  | `Date.now() - fetchedAt.getTime() > CACHE_MAX_AGE_MS`                                                                    |
| Cache write         | `fetched_at`               | `new Date().toISOString()` at write time                                                                                 |
| Cache write         | `key`                      | identity key formula above                                                                                               |
| Eviction            | entries to drop            | sort `Object.entries` by `fetched_at` ascending, drop oldest until count ≤ cap                                           |
| Stale badge label   | text                       | `formatRelativeTime(fetchedAt.getTime())` from `lib/format.ts`                                                           |
| Retry countdown     | initial value              | `retryBackoffMs / 1000` rounded; `retryBackoffMs` from `runtime_info` `retry_backoff_ms` (new field in `RuntimeInfoDto`) |
| Retry countdown     | tick                       | `setInterval` decrementing by 1 each second                                                                              |
| Pool acquire        | client                     | `pool.pop()` or `DrugEyeClient::new()` if pool empty and total < 3                                                       |
| Pool release        | —                          | `pool.push(client)` after command completes or errors                                                                    |

**Key invariants:**

- `useDiskCache.set` always runs eviction before writing, keeping store size within cap.
- `useCachedResource` never shows a loading skeleton when stale data is available; it shows stale data immediately and updates in place.
- Pool `Mutex` is held only for the Vec operation (pop/push), never across the HTTP call.
- A `DrugEyeClient` returned to the pool after an error is safe: the client refreshes hidden fields on every POST.

**Security model:**

All cache data is local to the machine and OS user, written to `%APPDATA%\com.drugeye.desktop\` by `plugin-store`. No compliance scope applies.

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
- Retry countdown: disconnect network, search, confirm countdown appears and ticks
  down, reconnects and resolves. **AC-5**
- Staleness: set `CACHE_MAX_AGE_MS` to 1 ms in test, read a cache entry, confirm
  `isStale` is true. **AC-6**
- Eviction: write 51 search entries, confirm only 50 remain and the oldest is gone.
  **AC-7**

## Build plan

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

- `useDiskCache` is generic and reusable for future caching needs (e.g. price
  history from spec 0001 follow-up).
- Cache constants in `lib/constants.ts` are ready for the settings page when that
  feature is built.

## Follow-up

- [ ] Wire `CACHE_MAX_AGE_MS`, `CACHE_MAX_SEARCH`, `CACHE_MAX_DETAILS`, and
      `CACHE_MAX_GNAME` into the settings page (future enhancement) so users can tune
      them without a rebuild.
- [ ] Add a "Clear cache" button to the settings page or sidebar source card for
      users who want to force a full re-fetch.
- [ ] The retry countdown uses `runtime.data.retry_backoff` as a proxy for the
      backoff interval, but the Rust client uses linear backoff with jitter; a future
      improvement is to emit per-attempt timing through the IPC error payload.

## Migration plan

**Strategy**: no migration needed.

The existing `Mutex<Option<DrugEyeClient>>` is replaced in place. No live data is
transformed. The cache store files are new; absence is treated as a cache miss on
first open. Rolling back is a one-line revert to `Mutex<Option<DrugEyeClient>>` and
removing the new cache hooks.
