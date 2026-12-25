import {
  CACHE_MAX_DETAILS,
  CACHE_MAX_GNAME,
  CACHE_MAX_SEARCH,
} from "./constants";

interface PersistedQuery {
  queryKey?: unknown;
  dehydratedAt?: unknown;
  state?: {
    dataUpdatedAt?: unknown;
  };
}

interface PersistedClientBlob {
  clientState?: {
    queries?: unknown;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function queryRoute(query: PersistedQuery): string | null {
  if (!Array.isArray(query.queryKey)) return null;
  const path = query.queryKey[0];
  if (typeof path === "string") return path;
  if (Array.isArray(path) && typeof path[0] === "string") return path[0];
  return null;
}

function fetchedAt(query: PersistedQuery): number {
  const updated = query.state?.dataUpdatedAt;
  if (typeof updated === "number" && Number.isFinite(updated)) return updated;
  const dehydrated = query.dehydratedAt;
  if (typeof dehydrated === "number" && Number.isFinite(dehydrated)) {
    return dehydrated;
  }
  return 0;
}

function oldestIndexes(
  queries: PersistedQuery[],
  indexes: number[],
  cap: number,
): number[] {
  if (indexes.length <= cap) return [];
  const sorted = [...indexes].sort((a, b) => {
    const delta = fetchedAt(queries[a]) - fetchedAt(queries[b]);
    return delta !== 0 ? delta : a - b;
  });
  return sorted.slice(0, indexes.length - cap);
}

/**
 * Enforce the per-type disk cache caps on a serialized TanStack Query cache
 * blob. The oldest entries by `dataUpdatedAt` are dropped first.
 */
export function pruneCacheBlob(serialized: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return serialized;
  }

  if (!isRecord(parsed)) return serialized;
  const blob = parsed as PersistedClientBlob;
  if (!isRecord(blob.clientState)) return serialized;
  if (!Array.isArray(blob.clientState.queries)) return serialized;

  const queries = blob.clientState.queries as PersistedQuery[];
  const search: number[] = [];
  const details: number[] = [];
  const gname: number[] = [];

  queries.forEach((query, index) => {
    const route = queryRoute(query);
    if (route === "search") search.push(index);
    else if (route === "get_details") details.push(index);
    else if (route === "get_similars" || route === "get_alternatives") {
      gname.push(index);
    }
  });

  const dropped = new Set<number>([
    ...oldestIndexes(queries, search, CACHE_MAX_SEARCH),
    ...oldestIndexes(queries, details, CACHE_MAX_DETAILS),
    ...oldestIndexes(queries, gname, CACHE_MAX_GNAME),
  ]);
  if (dropped.size === 0) return serialized;

  return JSON.stringify({
    ...parsed,
    clientState: {
      ...blob.clientState,
      queries: queries.filter((_, index) => !dropped.has(index)),
    },
  });
}
