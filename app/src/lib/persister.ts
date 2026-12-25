import { load as loadStore } from "@tauri-apps/plugin-store";
import type { AsyncStorage } from "@tanstack/query-persist-client-core";

const STORE_FILE = "superdrugeye-cache-query.json";
const STORE_KEY = "superdrugeye.query.cache";

export const pluginStoreStorage: AsyncStorage<string> = {
  async getItem(_key: string): Promise<string | null> {
    const store = await loadStore(STORE_FILE);
    const value = await store.get<string>(STORE_KEY);
    return value ?? null;
  },

  async setItem(_key: string, value: string): Promise<void> {
    const store = await loadStore(STORE_FILE);
    await store.set(STORE_KEY, value);
    await store.save();
  },

  async removeItem(_key: string): Promise<void> {
    const store = await loadStore(STORE_FILE);
    await store.delete(STORE_KEY);
    await store.save();
  },
};
