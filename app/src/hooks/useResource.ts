import { useCallback, useEffect, useRef, useState } from "react";
import { toErrorInfo, type AppErrorInfo } from "../lib/api";

export type ResourceStatus = "idle" | "loading" | "success" | "error";

export interface ResourceResult<T> {
  status: ResourceStatus;
  data: T | null;
  error: AppErrorInfo | null;
  retry: () => void;
}

interface ResourceState<T> {
  requestId: string | null;
  status: ResourceStatus;
  data: T | null;
  error: AppErrorInfo | null;
}

/**
 * Fetches a resource lazily when `enabled` is true and caches the last result
 * for its key, including while the consumer is disabled (for example when a
 * different inspector tab is open).
 *
 * The effect starts at most one request per `key + reloadToken`. Responses are
 * accepted only while they still belong to the active request, so stale
 * responses from a previous key or retry are ignored. In-flight requests are
 * allowed to finish after the resource is disabled, which makes switching tabs
 * back feel instant.
 */
export function useResource<T>(
  key: string | null,
  enabled: boolean,
  load: () => Promise<T>,
): ResourceResult<T> {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<ResourceState<T>>({
    requestId: null,
    status: "idle",
    data: null,
    error: null,
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  const loadRef = useRef(load);
  loadRef.current = load;

  const startedRef = useRef<string | null>(null);
  const activeRequestRef = useRef<string | null>(null);

  const requestId = key ? `${key}::${reloadToken}` : null;

  useEffect(() => {
    if (!key || !enabled || !requestId) return;

    // Already loaded, loading, or failed for this exact request: keep it.
    if (stateRef.current.requestId === requestId) return;
    // React StrictMode re-runs effects; never duplicate an in-flight request.
    if (startedRef.current === requestId) return;

    startedRef.current = requestId;
    activeRequestRef.current = requestId;
    setState({ requestId, status: "loading", data: null, error: null });

    loadRef.current().then(
      (data) => {
        if (activeRequestRef.current !== requestId) return;
        setState({ requestId, status: "success", data, error: null });
      },
      (error: unknown) => {
        if (activeRequestRef.current !== requestId) return;
        setState({
          requestId,
          status: "error",
          data: null,
          error: toErrorInfo(error),
        });
      },
    );
  }, [key, enabled, requestId]);

  const retry = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  if (!key) {
    return { status: "idle", data: null, error: null, retry };
  }

  // Match any request for this key (regardless of retry token) so cached data
  // stays visible when the consumer becomes disabled.
  const hasCachedState =
    state.requestId === key ||
    (state.requestId?.startsWith(`${key}::`) ?? false);

  if (!enabled) {
    if (hasCachedState) {
      return {
        status: state.status,
        data: state.data,
        error: state.error,
        retry,
      };
    }
    return { status: "idle", data: null, error: null, retry };
  }

  if (requestId && state.requestId === requestId) {
    return {
      status: state.status,
      data: state.data,
      error: state.error,
      retry,
    };
  }

  return { status: "loading", data: null, error: null, retry };
}
