import { useCallback, useEffect, useRef, useState } from "react";
import { toErrorInfo, type AppErrorInfo } from "../lib/api";
import { CACHE_MAX_AGE_MS } from "../lib/constants";
import type { DiskCache, CacheEntry } from "./useDiskCache";

export type CachedResourceStatus = "idle" | "loading" | "success" | "error";

export interface CachedResourceResult<T> {
  status: CachedResourceStatus;
  data: T | null;
  fetchedAt: Date | null;
  isStale: boolean;
  error: AppErrorInfo | null;
  retry: () => void;
}

interface CachedState<T> {
  data: T | null;
  fetchedAt: Date | null;
  isStale: boolean;
  status: CachedResourceStatus;
  error: AppErrorInfo | null;
}

function isStaleEntry<T>(entry: CacheEntry<T>): boolean {
  return Date.now() - new Date(entry.fetched_at).getTime() > CACHE_MAX_AGE_MS;
}

/**
 * Serves stale disk data immediately on mount, then re-fetches in the
 * background. `isStale` is true until the fresh response arrives.
 *
 * Unlike `useResource`, this hook always shows cached data rather than a
 * loading skeleton when a disk entry exists, satisfying AC-1 and AC-6.
 */
export function useCachedResource<T>(
  key: string | null,
  enabled: boolean,
  load: () => Promise<T>,
  cache: DiskCache,
): CachedResourceResult<T> {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<CachedState<T>>({
    data: null,
    fetchedAt: null,
    isStale: false,
    status: "idle",
    error: null,
  });

  const loadRef = useRef(load);
  loadRef.current = load;

  const activeKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!key || !enabled) return;

    const requestKey = `${key}::${reloadToken}`;
    activeKeyRef.current = requestKey;

    let cancelled = false;

    async function run() {
      const entry = await cache.get<T>(key!);

      if (cancelled) return;

      if (entry) {
        const stale = isStaleEntry(entry);
        setState({
          data: entry.data,
          fetchedAt: new Date(entry.fetched_at),
          isStale: stale,
          status: stale ? "success" : "success",
          error: null,
        });
      } else {
        setState((prev) => ({
          ...prev,
          status: "loading",
          isStale: false,
          error: null,
        }));
      }

      try {
        const fresh = await loadRef.current();
        if (cancelled || activeKeyRef.current !== requestKey) return;
        await cache.set(key!, fresh);
        setState({
          data: fresh,
          fetchedAt: new Date(),
          isStale: false,
          status: "success",
          error: null,
        });
      } catch (err) {
        if (cancelled || activeKeyRef.current !== requestKey) return;
        // Keep stale data visible if we have it; only flip to error when nothing is cached.
        if (!entry) {
          setState({
            data: null,
            fetchedAt: null,
            isStale: false,
            status: "error",
            error: toErrorInfo(err),
          });
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [key, enabled, reloadToken, cache]);

  const retry = useCallback(() => {
    setReloadToken((t) => t + 1);
  }, []);

  if (!key) {
    return { status: "idle", data: null, fetchedAt: null, isStale: false, error: null, retry };
  }

  return { ...state, retry };
}
