# 0003. TanStack Query state refactor — rationale

## Context

The app has three custom hooks that together implement what TanStack Query does
natively. `useResource` deduplicates in-flight requests and caches results in memory
for the React tree's lifetime. `useCachedResource` added stale-while-revalidate
semantics and disk persistence on top of it. `useDiskCache` wraps `plugin-store` for
typed reads and writes with eviction. All three were written incrementally across specs
0001 and 0002 before the team discovered that `@orpc/tanstack-query` was already in
the dependency list.

The result is two cache layers doing overlapping work: the custom hooks handle fetch
deduplication, stale state, and disk writes manually, while TanStack Query (installed
but dormant) would handle all of that through `QueryClient`, query key deduplication,
and a persister adapter. Maintaining two systems with overlapping responsibilities is
technical debt that grows with every new fetch site.

The second problem is prop drilling. `retryBackoffMs` (sourced from `runtime_info`)
travels from `App` through `Inspector` into three tabs. `runtime` travels from `App`
into `Sidebar`. `activeTab` travels from `App` into both `Sidebar` and `Inspector`.
This is not a scalability concern, it is a readability and maintenance concern: a
reader of `OverviewTab` has to trace three levels up to find where `retryBackoffMs`
comes from. With TanStack Query, `runtime_info` is a query any component can call;
the value no longer needs to be threaded.

## Options considered

### Option 1: Keep the custom layer, add context for prop drilling only

Leave `useResource`, `useCachedResource`, `useDiskCache` as-is. Extract `runtime` into
a `RuntimeContext` and `activeTab` into an `InspectorContext` to remove the two most
visible drilling chains. No new dependencies beyond what is already installed.

**Pros**:

- Minimal change surface. Only the context extraction is new code.
- No risk of breaking the cache behavior that already works.

**Cons**:

- The underlying problem (two overlapping cache layers) is not solved.
- `useDiskCache` and `useCachedResource` are still custom code to maintain.
- `retryBackoffMs` drilling is only partially fixed (still needs `runtime_info` to
  reach tabs, just via context instead of props).
- TanStack Query stays installed but unused, which is confusing for anyone reading
  `package.json`.

### Option 2: TanStack Query with oRPC bridge, plugin-store persister, and context slices (chosen)

Replace the custom fetch and cache layer with TanStack Query wired through
`createRouterUtils(client)`. Add a thin `AsyncStorage` adapter over `plugin-store` for
persistence. Extract search state and inspector tab state into small React contexts.
Delete the superseded custom hooks.

**Pros**:

- Removes approximately 250 lines of custom cache logic.
- TanStack Query handles deduplication, background refetch, stale-while-revalidate,
  and persistence with a maintained library.
- `useQuery(orpc.runtime_info.queryOptions())` can be called in any component that
  needs `retryBackoffMs` or the live source label. No prop threading required.
- The oRPC bridge generates type safe query keys from the existing contract. No new
  type definitions.
- The race condition in `handleRecent` is eliminated by TanStack Query's key model:
  the last-set query key governs the active result.

**Cons**:

- Two new first party TanStack packages
  (`@tanstack/query-async-storage-persister`,
  `@tanstack/react-query-persist-client`).
- The persisted cache format changes from three typed store files to a single
  serialized blob. The first open after the migration is a cold start (old keys are
  not readable by the new query key format).
- `PersistQueryClientProvider` requires the persister to be ready before the tree
  hydrates, adding a small async step at startup.

### Option 3: Zustand for global state, TanStack Query for server state

Use Zustand for `search`, `selectedRecord`, `activeTab`, `favorites`, and tray state.
Use TanStack Query only for server fetches. No React contexts.

**Pros**:

- Zustand subscriptions are surgically precise: a loading state flip does not
  re-render unsubscribed components.
- Works well outside the React tree (useful for the prefetch fire-and-forget).

**Cons**:

- Adds Zustand as a new dependency when the problem (prop drilling) is fully solvable
  with React context slices scoped tightly enough to avoid unnecessary re-renders.
- The app has no cross-tree state that cannot be handled by a context provider placed
  close to its consumers.
- The benefit over Option 2 materializes only when the inspector starts doing complex
  async coordination or the app becomes multi-window, neither of which is in scope.

## Rationale

Option 1 solves the symptom (visible prop drilling) without addressing the root cause
(two overlapping cache layers). It leaves `useDiskCache` and `useCachedResource` as
ongoing maintenance burden and leaves TanStack Query unused despite being installed.

Option 3 is worth revisiting if the app adds features that require cross-tree state
updates at high frequency (e.g. a live price feed) or multi-window coordination.
Neither is planned, so Option 3 adds a dependency ahead of a need that may never
arrive.

Option 2 is chosen because it eliminates the custom layer completely, uses the
library that is already in `package.json`, and solves the prop drilling chains as a
side effect of components being able to call `useQuery(orpc.runtime_info.queryOptions())`
directly. The cost is two additional first party TanStack packages that follow the
same release cadence as the already installed `@tanstack/react-query`, and a one-time
cold start for the cache after the migration.

**Implementation note**: the HTTP retry loop remains in the Rust transport, which
emits per-attempt `upstream-retry` progress events. Components consume those events
through `hooks/useUpstreamRetry.ts` and source stale badge labels from `useQuery`
timestamps; `runtime_info.retry_backoff_ms` is configuration information, not a
countdown fallback.

## References

**Project sources**:

- `app/package.json` — confirms `@tanstack/react-query ^5.108.9` and
  `@orpc/tanstack-query 2.0.0-beta.55` already installed
- `app/src/rpc/client.ts` — the `client` instance `createRouterUtils` wraps
- `app/src/hooks/useResource.ts` — custom deduplication and in-memory cache
- `app/src/hooks/useCachedResource.ts` — stale-while-revalidate over `useDiskCache`
- `app/src/hooks/useDiskCache.ts` — `plugin-store` adapter with manual eviction
- `app/src/lib/cache.ts` — shared cache singletons used by tabs and `App`
- `docs/specs/0002-persistent-cache-and-prefetch.md` — the spec this refactor supersedes
  in behavior

**Practices**:

- Stale-while-revalidate: serve cached data immediately, refresh in background
- Strangler pattern: new layer coexists with old until all consumers are migrated,
  then old layer is deleted (steps 1 to 5 introduce, steps 8 to 13 migrate,
  step 14 deletes)
- Single source of truth: one `QueryClient` instance, one persisted store file
