import { useEffect, useMemo, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Inspector } from "./components/Inspector";
import { ResultsPanel, type ResultEntry } from "./components/ResultsPanel";
import { SearchBar } from "./components/SearchBar";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { useRecentSearches, type RecentSearch } from "./hooks/useRecentSearches";
import { useResource } from "./hooks/useResource";
import { useTheme } from "./hooks/useTheme";
import { useWindowReveal } from "./hooks/useWindowReveal";
import {
  api,
  toErrorInfo,
  type AppErrorInfo,
  type DrugRecord,
  type RuntimeInfo,
  type SearchButton,
  type SearchOutput,
} from "./lib/api";
import { hostOf, recordKey, recordMatches } from "./lib/format";
import type { InspectorTab, SearchPhase } from "./lib/types";

interface SearchUiState {
  phase: SearchPhase;
  query: { term: string; button: SearchButton } | null;
  output: SearchOutput | null;
  error: AppErrorInfo | null;
}

const INITIAL_SEARCH: SearchUiState = {
  phase: "idle",
  query: null,
  output: null,
  error: null,
};

const SEARCH_INPUT_ID = "drugeye-search";

function App() {
  const [term, setTerm] = useState("");
  const [mode, setMode] = useState<SearchButton>("search");
  const [search, setSearch] = useState<SearchUiState>(INITIAL_SEARCH);
  const [selectedRecord, setSelectedRecord] = useState<DrugRecord | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>("overview");
  const searchRequestRef = useRef(0);

  const { theme, toggleTheme } = useTheme();
  const { recent, remember, clear } = useRecentSearches();
  useWindowReveal();
  const runtime = useResource<RuntimeInfo>("runtime", true, () =>
    api.runtimeInfo(),
  );

  const pending = search.phase === "loading";

  async function performSearch(rawTerm: string, button: SearchButton) {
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
    setActiveTab("overview");
    remember(queryTerm, button);

    try {
      const output = await api.search(queryTerm, button);
      if (requestId !== searchRequestRef.current) return;
      setSearch({
        phase: "success",
        query: { term: output.term, button: output.button },
        output,
        error: null,
      });
      setSelectedRecord(output.records[0] ?? null);
    } catch (error) {
      if (requestId !== searchRequestRef.current) return;
      setSearch({
        phase: "error",
        query: { term: queryTerm, button },
        output: null,
        error: toErrorInfo(error),
      });
    }
  }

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

  const handleSelect = (value: string | null) => {
    if (!value) {
      setSelectedRecord(null);
      return;
    }
    const entry = resultEntries.find((candidate) => candidate.id === value);
    setSelectedRecord(entry?.record ?? null);
  };

  const handleExample = (example: string) => {
    setTerm(example);
    void performSearch(example, mode);
  };

  const handleRecent = (item: RecentSearch) => {
    setTerm(item.term);
    setMode(item.button);
    void performSearch(item.term, item.button);
  };

  const handleRetrySearch = () => {
    if (!search.query) return;
    void performSearch(search.query.term, search.query.button);
  };

  useEffect(() => {
    const focusSearch = () => {
      const input = document.getElementById(SEARCH_INPUT_ID);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        focusSearch();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const runtimeHost = runtime.data ? hostOf(runtime.data.base_url) : null;
  const liveLabel =
    runtime.status === "success"
      ? `Live · ${runtimeHost ?? "DrugEye"}`
      : runtime.status === "error"
        ? "Source offline"
        : runtime.status === "loading"
          ? "Connecting…"
          : "Source idle";

  const liveTitle =
    runtime.status === "error" && runtime.error
      ? runtime.error.message
      : runtime.data?.base_url ?? "Reading DrugEye source configuration";

  return (
    <div className="app-frame">
      <TitleBar
        liveLabel={liveLabel}
        liveStatus={runtime.status}
        liveTitle={liveTitle}
      />
      <div className="app-shell">
        <Sidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          hasSelection={selectedRecord !== null}
          recent={recent}
          onRecentSearch={handleRecent}
          onClearRecent={clear}
          runtime={runtime}
        />

        <main className="main">
          <header className="topbar">
            <div className="topbar-title">
              <h1>Explorer</h1>
              <span className="topbar-sub">
                Search DrugEye and inspect medicines side by side
              </span>
            </div>
            <div className="topbar-actions">
              <div className="theme-toggle" role="group" aria-label="Appearance">
                <Sun
                  className={`theme-icon${theme === "light" ? " is-active" : ""}`}
                  size={15}
                  aria-hidden="true"
                />
                <Switch
                  className="switch theme-switch"
                  checked={theme === "dark"}
                  onCheckedChange={(checked) => {
                    if (checked !== (theme === "dark")) toggleTheme();
                  }}
                  aria-label="Dark theme"
                >
                  <SwitchThumb className="switch-thumb" />
                </Switch>
                <Moon
                  className={`theme-icon${theme === "dark" ? " is-active" : ""}`}
                  size={15}
                  aria-hidden="true"
                />
              </div>
            </div>
          </header>

          <SearchBar
            term={term}
            onTermChange={setTerm}
            mode={mode}
            onModeChange={setMode}
            pending={pending}
            onSubmit={() => {
              void performSearch(term, mode);
            }}
            onExample={handleExample}
            inputId={SEARCH_INPUT_ID}
          />

          <div className="workbench">
            <ResultsPanel
              phase={search.phase}
              output={search.output}
              query={search.query}
              error={search.error}
              entries={resultEntries}
              selectedValue={selectedValue}
              onSelect={handleSelect}
              onRetry={handleRetrySearch}
            />
            <Inspector
              record={selectedRecord}
              activeTab={activeTab}
              onTabChange={setActiveTab}
            />
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
