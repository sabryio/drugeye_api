import { useCallback, useEffect, useRef, useState } from "react";
import { load as loadStore } from "@tauri-apps/plugin-store";
import type { DrugRecord } from "../rpc/contract";
import { recordKey } from "../lib/format";
import { FAVORITES_STORE_KEY } from "../lib/constants";

export interface FavoriteRecord {
  record: DrugRecord;
  pinned_at: string;
}

export type FavoritesError = "load_failed" | "save_failed";

function isFavoriteRecord(value: unknown): value is FavoriteRecord {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.pinned_at === "string" &&
    v.record !== null &&
    typeof v.record === "object"
  );
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<FavoriteRecord[]>([]);
  const [storeError, setStoreError] = useState<FavoritesError | null>(null);
  const storeRef = useRef<Awaited<ReturnType<typeof loadStore>> | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const store = await loadStore("superdrugeye-favorites.json");
        if (cancelled) return;
        storeRef.current = store;
        const raw = await store.get<unknown[]>(FAVORITES_STORE_KEY);
        if (cancelled) return;
        if (Array.isArray(raw)) {
          setFavorites(raw.filter(isFavoriteRecord));
        }
      } catch (err) {
        if (!cancelled) {
          console.error("[useFavorites] load failed", err);
          setStoreError("load_failed");
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const store = storeRef.current;
    if (!store) return;
    store
      .set(FAVORITES_STORE_KEY, favorites)
      .then(() => store.save())
      .catch((err) => {
        console.error("[useFavorites] save failed", err);
        setStoreError("save_failed");
      });
  }, [favorites]);

  const add = useCallback((record: DrugRecord) => {
    const key = recordKey(record);
    setFavorites((current) => {
      if (current.some((f) => recordKey(f.record) === key)) return current;
      return [{ record, pinned_at: new Date().toISOString() }, ...current];
    });
  }, []);

  const remove = useCallback((record: DrugRecord) => {
    const key = recordKey(record);
    setFavorites((current) =>
      current.filter((f) => recordKey(f.record) !== key),
    );
  }, []);

  const isFavorite = useCallback(
    (record: DrugRecord) => {
      const key = recordKey(record);
      return favorites.some((f) => recordKey(f.record) === key);
    },
    [favorites],
  );

  return { favorites, add, remove, isFavorite, storeError };
}
