import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import type { ReactNode } from "react";
import { produce } from "immer";
import {
  useIsRestoring,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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

export interface SearchState {
  phase: SearchPhase;
  query: { term: string; button: SearchButton } | null;
  output: SearchOutput | null;
  error: AppErrorInfo | null;
  isStale: boolean;
  dataUpdatedAt: number;
  isFetching: boolean;
}

interface State {
  term: string;
  mode: SearchButton;
  activeQuery: { term: string; button: SearchButton } | null;
  selectedRecord: DrugRecord | null;
  autoSelectFirst: boolean;
}

type Action =
  | { type: "input/term"; term: string }
  | { type: "input/mode"; mode: SearchButton }
  | { type: "search/start"; term: string; button: SearchButton }
  | { type: "restore"; term: string; button: SearchButton; record: DrugRecord | null; autoSelectFirst: boolean }
  | { type: "select"; record: DrugRecord | null }
  | { type: "select/first"; record: DrugRecord | null };

const INITIAL: State = {
  term: "",
  mode: "search",
  activeQuery: null,
  selectedRecord: null,
  autoSelectFirst: false,
};

const reducer = produce((draft: State, action: Action) => {
  switch (action.type) {
    case "input/term":
      draft.term = action.term;
      break;
    case "input/mode":
      draft.mode = action.mode;
      break;
    case "search/start":
      draft.term = action.term;
      draft.mode = action.button;
      draft.activeQuery = { term: action.term, button: action.button };
      draft.selectedRecord = null;
      draft.autoSelectFirst = true;
      break;
    case "restore":
      draft.term = action.term;
      draft.mode = action.button;
      draft.activeQuery = { term: action.term, button: action.button };
      draft.selectedRecord = action.record;
      draft.autoSelectFirst = action.autoSelectFirst;
      break;
    case "select":
      draft.selectedRecord = action.record;
      draft.autoSelectFirst = false;
      break;
    case "select/first":
      if (draft.autoSelectFirst) {
        draft.selectedRecord = action.record;
        draft.autoSelectFirst = false;
      }
      break;
  }
});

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
  selectRecord: (record: DrugRecord | null) => void;
  handleRecent: (item: RecentSearch) => void;
  handleExample: (example: string) => void;
  handleRetrySearch: () => void;
  clearRecent: () => void;
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const isRestoring = useIsRestoring();
  const didRestoreRef = useRef(false);

  const { recent, remember, clear } = useRecentSearches();

  const activeTerm = state.activeQuery?.term ?? "";
  const activeButton = state.activeQuery?.button ?? "search";
  const activeQueryEnabled = state.activeQuery !== null;

  const searchQuery = useQuery({
    ...orpc.search.queryOptions({
      input: { input: { term: activeTerm, button: activeButton } },
    }),
    enabled: activeQueryEnabled,
  });

  // Seed UI state from the persisted cache once PersistQueryClientProvider
  // has finished hydrating (isRestoring flips from true → false on first open).
  // Pick the most recent recent-search entry that actually has cached output.
  useEffect(() => {
    if (isRestoring || didRestoreRef.current) return;
    didRestoreRef.current = true;

    for (const item of recent) {
      const queryKey = orpc.search.queryKey({
        input: { input: { term: item.term, button: item.button } },
      });
      const cached = queryClient.getQueryData<SearchOutput>(queryKey);
      if (!cached) continue;

      dispatch({
        type: "restore",
        term: item.term,
        button: item.button,
        record: cached.records[0] ?? null,
        autoSelectFirst: false,
      });
      // Mark the hydrated query stale so the observer keeps showing the cached
      // results with a stale badge while revalidating in the background.
      void queryClient.invalidateQueries({ queryKey });
      break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRestoring]);

  const searchOutput = activeQueryEnabled ? searchQuery.data : undefined;
  const queryError =
    activeQueryEnabled && searchOutput === undefined && searchQuery.error
      ? toErrorInfo(searchQuery.error)
      : null;

  const phase: SearchPhase = !activeQueryEnabled
    ? "idle"
    : searchOutput !== undefined
      ? "success"
      : searchQuery.isFetching || !queryError
        ? "loading"
        : "error";
  const searchError = phase === "error" ? queryError : null;

  const searchIsStale =
    phase === "success" &&
    searchQuery.dataUpdatedAt > 0 &&
    (searchQuery.isStale || searchQuery.isRefetchError);

  const search = useMemo<SearchState>(
    () => ({
      phase,
      query: state.activeQuery,
      output: searchOutput ?? null,
      error: searchError,
      isStale: searchIsStale,
      dataUpdatedAt: searchQuery.dataUpdatedAt,
      isFetching: searchQuery.isFetching,
    }),
    [
      phase,
      state.activeQuery,
      searchOutput,
      searchError,
      searchIsStale,
      searchQuery.dataUpdatedAt,
      searchQuery.isFetching,
    ],
  );

  useEffect(() => {
    if (!state.autoSelectFirst) return;
    if (!searchOutput) return;
    dispatch({
      type: "select/first",
      record: searchOutput.records[0] ?? null,
    });
  }, [state.autoSelectFirst, searchOutput]);

  const performSearch = useCallback(
    (rawTerm: string, button: SearchButton) => {
      const term = rawTerm.trim();
      if (!term) return;

      const queryKey = orpc.search.queryKey({
        input: { input: { term, button } },
      });
      dispatch({ type: "search/start", term, button });
      remember(term, button);
      void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient, remember],
  );

  const resultEntries = useMemo<ResultEntry[]>(() => {
    const records =
      phase === "success" && searchOutput ? searchOutput.records : [];
    return records.map((record, index) => ({
      id: `${recordKey(record)}::${index}`,
      record,
    }));
  }, [phase, searchOutput]);

  const selectedValue = useMemo(() => {
    if (!state.selectedRecord) return null;
    return (
      resultEntries.find((entry) =>
        recordMatches(entry.record, state.selectedRecord!),
      )?.id ?? null
    );
  }, [resultEntries, state.selectedRecord]);

  const selectRecord = useCallback((record: DrugRecord | null) => {
    dispatch({ type: "select", record });
  }, []);

  const handleSelect = useCallback(
    (value: string | null) => {
      if (!value) {
        dispatch({ type: "select", record: null });
        return;
      }
      const entry = resultEntries.find((candidate) => candidate.id === value);
      dispatch({ type: "select", record: entry?.record ?? null });
    },
    [resultEntries],
  );

  const handleRecent = useCallback(
    (item: RecentSearch) => {
      const queryKey = orpc.search.queryKey({
        input: { input: { term: item.term, button: item.button } },
      });
      const cached = queryClient.getQueryData<SearchOutput>(queryKey);

      dispatch({
        type: "restore",
        term: item.term,
        button: item.button,
        record: cached?.records[0] ?? null,
        autoSelectFirst: !cached,
      });
      if (!cached) remember(item.term, item.button);
      void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient, remember],
  );

  const handleExample = useCallback(
    (example: string) => {
      performSearch(example, state.mode);
    },
    [state.mode, performSearch],
  );

  const handleRetrySearch = useCallback(() => {
    if (!state.activeQuery) return;
    performSearch(state.activeQuery.term, state.activeQuery.button);
  }, [state.activeQuery, performSearch]);

  const value: SearchContextValue = {
    term: state.term,
    setTerm: (term) => dispatch({ type: "input/term", term }),
    mode: state.mode,
    setMode: (mode) => dispatch({ type: "input/mode", mode }),
    search,
    selectedRecord: state.selectedRecord,
    resultEntries,
    selectedValue,
    pending: phase === "loading",
    recent,
    performSearch,
    handleSelect,
    selectRecord,
    handleRecent,
    handleExample,
    handleRetrySearch,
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
