import { load as loadStore } from "@tauri-apps/plugin-store";

export interface CacheEntry<T> {
  key: string;
  data: T;
  fetched_at: string;
}

type StoreHandle = Awaited<ReturnType<typeof loadStore>>;

async function openStore(filename: string): Promise<StoreHandle> {
  return loadStore(filename);
}

async function readAll<T>(
  store: StoreHandle,
  storeKey: string,
): Promise<Record<string, CacheEntry<T>>> {
  const raw = await store.get<Record<string, CacheEntry<T>>>(storeKey);
  if (!raw || typeof raw !== "object") return {};
  return raw;
}

async function writeAll<T>(
  store: StoreHandle,
  storeKey: string,
  entries: Record<string, CacheEntry<T>>,
): Promise<void> {
  await store.set(storeKey, entries);
  await store.save();
}

function evict<T>(
  entries: Record<string, CacheEntry<T>>,
  cap: number,
): Record<string, CacheEntry<T>> {
  const pairs = Object.entries(entries);
  if (pairs.length <= cap) return entries;
  pairs.sort((a, b) => a[1].fetched_at.localeCompare(b[1].fetched_at));
  return Object.fromEntries(pairs.slice(pairs.length - cap));
}

export interface DiskCache {
  get<T>(key: string): Promise<CacheEntry<T> | null>;
  set<T>(key: string, data: T): Promise<void>;
  invalidate(key: string): Promise<void>;
}

export function createDiskCache(
  filename: string,
  storeKey: string,
  cap: number,
): DiskCache {
  return {
    async get<T>(key: string): Promise<CacheEntry<T> | null> {
      const store = await openStore(filename);
      const entries = await readAll<T>(store, storeKey);
      return entries[key] ?? null;
    },

    async set<T>(key: string, data: T): Promise<void> {
      const store = await openStore(filename);
      const entries = await readAll<T>(store, storeKey);
      entries[key] = { key, data, fetched_at: new Date().toISOString() };
      const trimmed = evict(entries, cap);
      await writeAll(store, storeKey, trimmed);
    },

    async invalidate(key: string): Promise<void> {
      const store = await openStore(filename);
      const entries = await readAll<unknown>(store, storeKey);
      if (!(key in entries)) return;
      delete entries[key];
      await writeAll(store, storeKey, entries);
    },
  };
}
