import { QueryClient } from "@tanstack/react-query";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { CACHE_MAX_AGE_MS } from "./constants";
import { pluginStoreStorage } from "./persister";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: CACHE_MAX_AGE_MS,
      gcTime: Infinity,
      // The Rust transport owns the HTTP retry loop (linear backoff with
      // progress events), so TanStack Query must not retry a command again.
      retry: false,
    },
  },
});

export const persister = createAsyncStoragePersister({
  storage: pluginStoreStorage,
});
