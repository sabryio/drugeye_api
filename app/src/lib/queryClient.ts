import { QueryClient } from "@tanstack/react-query";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { CACHE_MAX_AGE_MS } from "./constants";
import { pluginStoreStorage } from "./persister";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: CACHE_MAX_AGE_MS,
      gcTime: Infinity,
    },
  },
});

export const persister = createAsyncStoragePersister({
  storage: pluginStoreStorage,
});
