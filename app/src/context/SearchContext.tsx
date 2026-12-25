import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useIsRestoring, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/orpc";
import {
  toErrorInfo,
  type AppErrorInfo,
  type DrugRecord,
  type SearchButton,
  type SearchOutput,
} from "../lib/api";
import { recordKey, recordMatches } from "../lib/format";
import type { SearchPhase } from "../lib/types";
import {
  useRecentSearches,
  type RecentSearch,
} from "../hooks/useRecentSearches";

export interface ResultEntry {
  id: string;
  record: DrugRecord;
}

interface SearchState {
  phase: SearchPhase;
  query: { term: string; button: SearchButton } | null;
  output: SearchOutput | null;
  error: AppErrorInfo | null;
}

const INITIAL_SEARCH: SearchState = {
  phase: "idle",
  query: null,
  output: null,
  error: null,
};

interface SearchContextValue {
  term: string;
  setTerm: (term: string) => void;
  mode: SearchButton;
  setMode: (mode: SearchButton) => void;
  search: SearchState;
  selectedRecord: DrugRecord | null;
  resultEntries: ResultEntry[];
  selectedValue: string | null;
  pending: boolean;
  recent: RecentSearch[];
  performSearch: (rawTerm: string, button: SearchButton) => void;
  handleSelect: (value: string | null) => void;
  handleRecent: (item: RecentSearch) => void;
  handleExample: (example: string) => void;
  handleRetrySearch: () => void;
  rememberSearch: (term: string, button: SearchButton) => void;
  clearRecent: () => void;
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [term, setTerm] = useState("");
  const [mode, setMode] = useState<SearchButton>("search");
  const [search, setSearch] = useState<SearchState>(INITIAL_SEARCH);
  const [selectedRecord, setSelectedRecord] = useState<DrugRecord | null>(null);
  const searchRequestRef = useRef(0);
  const isRestoring = useIsRestoring();

  const { recent, remember, clear } = useRecentSearches();

  // Seed UI state from the persisted cache once PersistQueryClientProvider
  // has finished hydrating (isRestoring flips from true → false on first open).
  useEffect(() => {
    if (isRestoring) return;
    const last = recent[0];
    if (!last) return;

    const queryKey = orpc.search.queryKey({
      input: { input: { term: last.term, button: last.button } },
    });
    const cached = queryClient.getQueryData<SearchOutput>(queryKey);
    if (!cached) return;

    setSearch({
      phase: "success",
      query: { term: cached.term, button: cached.button },
      output: cached,
      error: null,
    });
    setSelectedRecord(cached.records[0] ?? null);
    setTerm(last.term);
    setMode(last.button);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRestoring]);

  const performSearch = useCallback(
    (rawTerm: string, button: SearchButton) => {
      const queryTerm = rawTerm.trim();
      if (!queryTerm) return;

      const requestId = ++searchRequestRef.current;
      setSearch({
        phase: "loading",
        query: { term: queryTerm, button },
        output: null,
        error: null,
      });
      setSelectedRecord(null);
      remember(queryTerm, button);

      queryClient
        .query(
          orpc.search.queryOptions({
            input: { input: { term: queryTerm, button } },
          }),
        )
        .then(
          (output) => {
            if (requestId !== searchRequestRef.current) return;
            setSearch({
              phase: "success",
              query: { term: output.term, button: output.button },
              output,
              error: null,
            });
            setSelectedRecord(output.records[0] ?? null);
          },
          (error: unknown) => {
            if (requestId !== searchRequestRef.current) return;
            setSearch({
              phase: "error",
              query: { term: queryTerm, button },
              output: null,
              error: toErrorInfo(error),
            });
          },
        );
    },
    [queryClient, remember],
  );

  const resultEntries = useMemo<ResultEntry[]>(() => {
    const records =
      search.phase === "success" && search.output ? search.output.records : [];
    return records.map((record, index) => ({
      id: `${recordKey(record)}::${index}`,
      record,
    }));
  }, [search.phase, search.output]);

  const selectedValue = useMemo(() => {
    if (!selectedRecord) return null;
    return (
      resultEntries.find((entry) => recordMatches(entry.record, selectedRecord))
        ?.id ?? null
    );
  }, [resultEntries, selectedRecord]);

  const handleSelect = useCallback(
    (value: string | null) => {
      if (!value) {
        setSelectedRecord(null);
        return;
      }
      const entry = resultEntries.find((candidate) => candidate.id === value);
      setSelectedRecord(entry?.record ?? null);
    },
    [resultEntries],
  );

  const handleRecent = useCallback(
    (item: RecentSearch) => {
      setTerm(item.term);
      setMode(item.button);

      const requestId = ++searchRequestRef.current;
      const queryKey = orpc.search.queryKey({
        input: { input: { term: item.term, button: item.button } },
      });
      const cached = queryClient.getQueryData<SearchOutput>(queryKey);

      if (cached) {
        setSearch({
          phase: "success",
          query: { term: cached.term, button: cached.button },
          output: cached,
          error: null,
        });
        setSelectedRecord(cached.records[0] ?? null);
        void queryClient.refetchQueries({ queryKey });
      } else {
        setSearch({
          phase: "loading",
          query: { term: item.term, button: item.button },
          output: null,
          error: null,
        });
        setSelectedRecord(null);
        remember(item.term, item.button);

        queryClient
          .query(
            orpc.search.queryOptions({
              input: { input: { term: item.term, button: item.button } },
            }),
          )
          .then(
            (output) => {
              if (requestId !== searchRequestRef.current) return;
              setSearch({
                phase: "success",
                query: { term: output.term, button: output.button },
                output,
                error: null,
              });
              setSelectedRecord(output.records[0] ?? null);
            },
            (error: unknown) => {
              if (requestId !== searchRequestRef.current) return;
              setSearch({
                phase: "error",
                query: { term: item.term, button: item.button },
                output: null,
                error: toErrorInfo(error),
              });
            },
          );
      }
    },
    [queryClient, remember],
  );

  const handleExample = useCallback(
    (example: string) => {
      setTerm(example);
      performSearch(example, mode);
    },
    [mode, performSearch],
  );

  const handleRetrySearch = useCallback(() => {
    if (!search.query) return;
    performSearch(search.query.term, search.query.button);
  }, [search.query, performSearch]);

  const value: SearchContextValue = {
    term,
    setTerm,
    mode,
    setMode,
    search,
    selectedRecord,
    resultEntries,
    selectedValue,
    pending: search.phase === "loading",
    recent,
    performSearch,
    handleSelect,
    handleRecent,
    handleExample,
    handleRetrySearch,
    rememberSearch: remember,
    clearRecent: clear,
  };

  return (
    <SearchContext.Provider value={value}>{children}</SearchContext.Provider>
  );
}

export function useSearch(): SearchContextValue {
  const ctx = useContext(SearchContext);
  if (!ctx) throw new Error("useSearch must be used inside SearchProvider");
  return ctx;
}

export function useSelection(): {
  selectedRecord: DrugRecord | null;
  handleSelect: (value: string | null) => void;
} {
  const { selectedRecord, handleSelect } = useSearch();
  return { selectedRecord, handleSelect };
}
