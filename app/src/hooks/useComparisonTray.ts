import { useCallback, useState } from "react";
import type { DrugRecord } from "../rpc/contract";
import { recordKey } from "../lib/format";

export interface TrayEntry {
  id: string;
  record: DrugRecord;
}

const MAX_TRAY = 4;

export function useComparisonTray() {
  const [tray, setTray] = useState<TrayEntry[]>([]);

  const addToTray = useCallback((record: DrugRecord) => {
    const id = recordKey(record);
    setTray((current) => {
      if (current.length >= MAX_TRAY) return current;
      if (current.some((e) => e.id === id)) return current;
      return [...current, { id, record }];
    });
  }, []);

  const removeFromTray = useCallback((record: DrugRecord) => {
    const id = recordKey(record);
    setTray((current) => current.filter((e) => e.id !== id));
  }, []);

  const clearTray = useCallback(() => setTray([]), []);

  const isFull = tray.length >= MAX_TRAY;

  const isInTray = useCallback(
    (record: DrugRecord) => {
      const id = recordKey(record);
      return tray.some((e) => e.id === id);
    },
    [tray],
  );

  return { tray, addToTray, removeFromTray, clearTray, isFull, isInTray };
}
