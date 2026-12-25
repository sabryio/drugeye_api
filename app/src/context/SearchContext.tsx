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

interface State {
  term: string;
  mode: SearchButton;
  search: SearchState;
  selectedRecord: DrugRecord | null;
}

type Action =
  | { type: "input/term"; term: string }
  | { type: "input/mode"; mode: SearchButton }
  | { type: "search/start"; term: string; button: SearchButton }
  | { type: "search/success"; output: SearchOutput }
  | {
      type: "search/error";
      term: string;
      button: SearchButton;
      error: AppErrorInfo;
    }
  | { type: "select"; record: DrugRecord | null }
  | {
      type: "restore";
      output: SearchOutput;
      term: string;
      button: SearchButton;
    };

const INITIAL: State = {
  term: "",
  mode: "search",
  search: { phase: "idle", query: null, output: null, error: null },
  selectedRecord: null,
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
      draft.search = {
        phase: "loading",
        query: { term: action.term, button: action.button },
        output: null,
        error: null,
      };
      draft.selectedRecord = null;
      break;
    case "search/success":
      draft.search = {
        phase: "success",
        query: { term: action.output.term, button: action.output.button },
        output: action.output,
        error: null,
      };
      draft.selectedRecord = action.output.records[0] ?? null;
      break;
    case "search/error":
      draft.search = {
        phase: "error",
        query: { term: action.term, button: action.button },
        output: null,
        error: action.error,
      };
      break;
    case "select":
      draft.selectedRecord = action.record;
      break;
    case "restore":
      draft.term = action.term;
      draft.mode = action.button;
      draft.search = {
        phase: "success",
        query: { term: action.output.term, button: action.output.button },
        output: action.output,
        error: null,
      };
      draft.selectedRecord = action.output.records[0] ?? null;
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
  handleRecent: (item: RecentSearch) => void;
  handleExample: (example: string) => void;
  handleRetrySearch: () => void;
  clearRecent: () => void;
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(reducer, INITIAL);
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

    dispatch({
      type: "restore",
      output: cached,
      term: last.term,
      button: last.button,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRestoring]);

  const performSearch = useCallback(
    (rawTerm: string, button: SearchButton) => {
      const term = rawTerm.trim();
      if (!term) return;

      const requestId = ++searchRequestRef.current;
      dispatch({ type: "search/start", term, button });
      remember(term, button);

      queryClient
        .query(orpc.search.queryOptions({ input: { input: { term, button } } }))
        .then(
          (output) => {
            if (requestId !== searchRequestRef.current) return;
            dispatch({ type: "search/success", output });
          },
          (error: unknown) => {
            if (requestId !== searchRequestRef.current) return;
            dispatch({
              type: "search/error",
              term,
              button,
              error: toErrorInfo(error),
            });
          },
        );
    },
    [queryClient, remember],
  );

  const resultEntries = useMemo<ResultEntry[]>(() => {
    const records =
      state.search.phase === "success" && state.search.output
        ? state.search.output.records
        : [];
    return records.map((record, index) => ({
      id: `${recordKey(record)}::${index}`,
      record,
    }));
  }, [state.search.phase, state.search.output]);

  const selectedValue = useMemo(() => {
    if (!state.selectedRecord) return null;
    return (
      resultEntries.find((entry) =>
        recordMatches(entry.record, state.selectedRecord!),
      )?.id ?? null
    );
  }, [resultEntries, state.selectedRecord]);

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
      const requestId = ++searchRequestRef.current;
      const queryKey = orpc.search.queryKey({
        input: { input: { term: item.term, button: item.button } },
      });
      const cached = queryClient.getQueryData<SearchOutput>(queryKey);

      if (cached) {
        dispatch({
          type: "restore",
          output: cached,
          term: item.term,
          button: item.button,
        });
        void queryClient.refetchQueries({ queryKey });
      } else {
        dispatch({
          type: "search/start",
          term: item.term,
          button: item.button,
        });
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
              dispatch({ type: "search/success", output });
            },
            (error: unknown) => {
              if (requestId !== searchRequestRef.current) return;
              dispatch({
                type: "search/error",
                term: item.term,
                button: item.button,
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
      performSearch(example, state.mode);
    },
    [state.mode, performSearch],
  );

  const handleRetrySearch = useCallback(() => {
    if (!state.search.query) return;
    performSearch(state.search.query.term, state.search.query.button);
  }, [state.search.query, performSearch]);

  const value: SearchContextValue = {
    term: state.term,
    setTerm: (term) => dispatch({ type: "input/term", term }),
    mode: state.mode,
    setMode: (mode) => dispatch({ type: "input/mode", mode }),
    search: state.search,
    selectedRecord: state.selectedRecord,
    resultEntries,
    selectedValue,
    pending: state.search.phase === "loading",
    recent,
    performSearch,
    handleSelect,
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
