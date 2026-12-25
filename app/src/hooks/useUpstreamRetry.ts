import { useEffect, useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Payload emitted by the Rust HTTP transport before a retry backoff. */
export interface UpstreamRetryPayload {
  operation: string;
  url: string;
  attempt: number;
  max_attempts: number;
  delay_ms: number;
  message: string;
}

/** Live retry progress for one operation, timestamped on arrival. */
export interface RetryProgress {
  operation: string;
  url: string;
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  message: string;
  receivedAt: number;
}

type RetrySnapshot = Readonly<Record<string, RetryProgress>>;

let snapshot: RetrySnapshot = {};
const subscribers = new Set<() => void>();
let listening = false;
let starting = false;

function notify() {
  for (const subscriber of subscribers) subscriber();
}

function publish(payload: UpstreamRetryPayload) {
  if (
    typeof payload?.operation !== "string" ||
    payload.operation.length === 0 ||
    typeof payload.delay_ms !== "number"
  ) {
    return;
  }
  snapshot = {
    ...snapshot,
    [payload.operation]: {
      operation: payload.operation,
      url: typeof payload.url === "string" ? payload.url : "",
      attempt: typeof payload.attempt === "number" ? payload.attempt : 1,
      maxAttempts:
        typeof payload.max_attempts === "number" ? payload.max_attempts : 1,
      delayMs: Math.max(0, payload.delay_ms),
      message: typeof payload.message === "string" ? payload.message : "",
      receivedAt: Date.now(),
    },
  };
  notify();
}

function ensureRetryListener(): void {
  if (listening || starting || !isTauri()) return;
  starting = true;
  void listen<UpstreamRetryPayload>("upstream-retry", (event) => {
    publish(event.payload);
  })
    .then(() => {
      listening = true;
    })
    .catch(() => {
      // The listener will retry the next time a component subscribes.
    })
    .finally(() => {
      starting = false;
    });
}

export function clearUpstreamRetry(operation: string): void {
  if (!(operation in snapshot)) return;
  const next = { ...snapshot };
  delete next[operation];
  snapshot = next;
  notify();
}

function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

function getSnapshot(): RetrySnapshot {
  return snapshot;
}

export function useUpstreamRetry(
  operation: string,
  active: boolean,
): RetryProgress | null {
  useEffect(() => {
    ensureRetryListener();
  }, []);

  const all = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Clear progress when the operation stops fetching or its consumer unmounts
  // so a later fetch never starts with a stale countdown from a prior error.
  useEffect(() => {
    if (!active) {
      clearUpstreamRetry(operation);
      return;
    }
    return () => {
      clearUpstreamRetry(operation);
    };
  }, [active, operation]);

  if (!active) return null;
  return all[operation] ?? null;
}
