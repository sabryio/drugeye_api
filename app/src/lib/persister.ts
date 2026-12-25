import { load as loadStore } from "@tauri-apps/plugin-store";
import type { AsyncStorage } from "@tanstack/query-persist-client-core";
import { pruneCacheBlob } from "./cacheEviction";

const STORE_FILE = "superdrugeye-cache-query.json";
const STORE_KEY = "superdrugeye.query.cache";

export const pluginStoreStorage: AsyncStorage<string> = {
  async getItem(_key: string): Promise<string | null> {
    const store = await loadStore(STORE_FILE);
    const value = await store.get<string>(STORE_KEY);
    if (value == null) return null;
    const pruned = pruneCacheBlob(value);
    if (pruned !== value) {
      await store.set(STORE_KEY, pruned);
      await store.save();
    }
    return pruned;
  },

  async setItem(_key: string, value: string): Promise<void> {
    const store = await loadStore(STORE_FILE);
    await store.set(STORE_KEY, pruneCacheBlob(value));
    await store.save();
  },

  async removeItem(_key: string): Promise<void> {
    const store = await loadStore(STORE_FILE);
    await store.delete(STORE_KEY);
    await store.save();
  },
};
