import { useCallback, useEffect, useState } from "react";
import type { SearchButton } from "../rpc/contract";

export interface RecentSearch {
  term: string;
  button: SearchButton;
  timestamp: number;
}

const STORAGE_KEY = "superdrugeye.recentSearches";
const MAX_RECENT = 6;

function loadRecent(): RecentSearch[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentSearch =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as RecentSearch).term === "string" &&
          typeof (item as RecentSearch).button === "string" &&
          typeof (item as RecentSearch).timestamp === "number",
      )
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function useRecentSearches() {
  const [recent, setRecent] = useState<RecentSearch[]>(loadRecent);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(recent));
    } catch {
      // Ignore storage failures.
    }
  }, [recent]);

  const remember = useCallback((term: string, button: SearchButton) => {
    setRecent((current) => {
      const next: RecentSearch[] = [
        { term, button, timestamp: Date.now() },
        ...current.filter(
          (item) =>
            !(
              item.term.toLowerCase() === term.toLowerCase() &&
              item.button === button
            ),
        ),
      ];
      return next.slice(0, MAX_RECENT);
    });
  }, []);

  const clear = useCallback(() => setRecent([]), []);

  return { recent, remember, clear };
}
