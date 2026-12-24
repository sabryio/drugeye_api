import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import {
  createDrawerController,
  type DrawerController,
} from "@ui-sdk/react/drawer";
import { ComparisonDrawer } from "./components/ComparisonDrawer";
import { ComparisonPanel } from "./components/ComparisonPanel";
import { ComparisonTray } from "./components/ComparisonTray";
import { Inspector } from "./components/Inspector";
import { ResultsPanel, type ResultEntry } from "./components/ResultsPanel";
import { SearchBar } from "./components/SearchBar";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { useFavorites } from "./hooks/useFavorites";
import { useComparisonTray } from "./hooks/useComparisonTray";
import {
  useRecentSearches,
  type RecentSearch,
} from "./hooks/useRecentSearches";
import { useResource } from "./hooks/useResource";
import { useTheme } from "./hooks/useTheme";
import { useWindowSize } from "./hooks/useWindowSize";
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
import { detailsCache, gnameCache, searchCache } from "./lib/cache";
import {
  hostOf,
  recordKey,
  recordMatches,
  detailsLookupName,
} from "./lib/format";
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

function searchOutputChanged(a: SearchOutput, b: SearchOutput): boolean {
  if (a.term !== b.term || a.button !== b.button) return true;
  if (a.records.length !== b.records.length) return true;
  return JSON.stringify(a.records) !== JSON.stringify(b.records);
}

const SEARCH_INPUT_ID = "drugeye-search";
const WIDE_LAYOUT_MIN_WIDTH = 1280;

function App() {
  const [term, setTerm] = useState("");
  const [mode, setMode] = useState<SearchButton>("search");
  const [search, setSearch] = useState<SearchUiState>(INITIAL_SEARCH);
  const [selectedRecord, setSelectedRecord] = useState<DrugRecord | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>("overview");
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const searchRequestRef = useRef(0);
  const drawerRef = useRef<DrawerController | null>(null);

  const { theme, toggleTheme } = useTheme();
  const { recent, remember, clear } = useRecentSearches();
  const { favorites, add, remove, isFavorite, storeError } = useFavorites();
  const { tray, addToTray, removeFromTray, isFull, isInTray } =
    useComparisonTray();
  const { width } = useWindowSize();
  const isWide = width >= WIDE_LAYOUT_MIN_WIDTH;
  useWindowReveal();
  const runtime = useResource<RuntimeInfo>("runtime", true, () =>
    api.runtimeInfo(),
  );

  if (drawerRef.current === null) {
    drawerRef.current = createDrawerController();
  }
  const drawerController = drawerRef.current;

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
      void searchCache.set(
        `search:${queryTerm.toLowerCase()}:${button}`,
        output,
      );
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

    const cacheKey = `search:${item.term.toLowerCase()}:${item.button}`;
    const requestId = ++searchRequestRef.current;

    async function restoreOrFetch() {
      const entry = await searchCache.get<SearchOutput>(cacheKey);
      if (requestId !== searchRequestRef.current) return;

      if (!entry) {
        void performSearch(item.term, item.button);
        return;
      }

      setSearch({
        phase: "success",
        query: { term: entry.data.term, button: entry.data.button },
        output: entry.data,
        error: null,
      });
      setSelectedRecord(entry.data.records[0] ?? null);

      try {
        const fresh = await api.search(item.term, item.button);
        if (requestId !== searchRequestRef.current) return;
        await searchCache.set(cacheKey, fresh);
        if (searchOutputChanged(entry.data, fresh)) {
          setSearch({
            phase: "success",
            query: { term: fresh.term, button: fresh.button },
            output: fresh,
            error: null,
          });
          setSelectedRecord(fresh.records[0] ?? null);
        }
      } catch {
        // Keep showing stale data if the re-fetch fails.
      }
    }

    void restoreOrFetch();
  };

  const handleRetrySearch = () => {
    if (!search.query) return;
    void performSearch(search.query.term, search.query.button);
  };

  const toggleFavorite = useCallback(
    (record: DrugRecord) => {
      if (isFavorite(record)) remove(record);
      else add(record);
    },
    [add, remove, isFavorite],
  );

  const toggleTray = useCallback(
    (record: DrugRecord) => {
      if (isInTray(record)) removeFromTray(record);
      else addToTray(record);
    },
    [addToTray, removeFromTray, isInTray],
  );

  const handleSelectFavorite = useCallback(
    (record: DrugRecord) => {
      const entry = resultEntries.find((candidate) =>
        recordMatches(candidate.record, record),
      );
      setSelectedRecord(entry ? entry.record : record);
      setActiveTab("overview");
    },
    [resultEntries],
  );

  const openComparison = useCallback(() => {
    if (tray.length < 2) return;
    setComparisonOpen(true);
  }, [tray.length]);

  const closeComparison = useCallback(() => {
    setComparisonOpen(false);
  }, []);

  // The comparison stays open across the wide threshold switch; only its
  // rendering mode (panel vs drawer) follows the window width (AC-9).

  // The tray emptying collapses the bar and closes any open comparison.
  useEffect(() => {
    if (tray.length === 0) closeComparison();
  }, [tray.length, closeComparison]);

  useEffect(() => {
    const last = recent[0];
    if (!last) return;

    const cacheKey = `search:${last.term.toLowerCase()}:${last.button}`;
    let cancelled = false;

    async function restore() {
      const entry = await searchCache.get<SearchOutput>(cacheKey);
      if (cancelled || !entry) return;

      setSearch({
        phase: "success",
        query: { term: entry.data.term, button: entry.data.button },
        output: entry.data,
        error: null,
      });
      setSelectedRecord(entry.data.records[0] ?? null);
      setTerm(last.term);
      setMode(last.button);

      // Background re-fetch to replace stale data.
      try {
        const fresh = await api.search(last.term, last.button);
        if (cancelled) return;
        await searchCache.set(cacheKey, fresh);
        if (searchOutputChanged(entry.data, fresh)) {
          setSearch({
            phase: "success",
            query: { term: fresh.term, button: fresh.button },
            output: fresh,
            error: null,
          });
          setSelectedRecord(fresh.records[0] ?? null);
        }
      } catch {
        // Keep showing stale data if the re-fetch fails.
      }
    }

    void restore();
    return () => {
      cancelled = true;
    };
    // Run once on mount only; `recent` from localStorage is stable at this point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedRecord) return;

    const name = detailsLookupName(selectedRecord);
    const gname = selectedRecord.gname?.trim() ?? "";

    void api
      .getDetails(name)
      .then((details) => detailsCache.set(`details:${name}`, details));

    if (gname) {
      void api
        .getSimilars(gname)
        .then((list) => gnameCache.set(`gname:${gname}:geno`, list));
      void api
        .getAlternatives(gname)
        .then((list) => gnameCache.set(`gname:${gname}:alto`, list));
    }
  }, [selectedRecord]);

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
      : (runtime.data?.base_url ?? "Reading DrugEye source configuration");

  const comparisonVisible = comparisonOpen && tray.length >= 2;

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
          favorites={favorites}
          storeError={storeError}
          onSelectFavorite={handleSelectFavorite}
          onRemoveFavorite={remove}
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
              <div
                className="theme-toggle"
                role="group"
                aria-label="Appearance"
              >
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

          <div className="main-flow">
            <Resizable
              className="workbench resizable-workbench"
              orientation="horizontal"
              autoSaveId="drugeye.workbenchLayout"
            >
              <ResizablePanel
                id="workbench-results"
                className="resizable-panel"
                defaultSize={comparisonVisible ? 25 : 43}
                minSize={20}
              >
                <ResultsPanel
                  phase={search.phase}
                  output={search.output}
                  query={search.query}
                  error={search.error}
                  entries={resultEntries}
                  selectedValue={selectedValue}
                  onSelect={handleSelect}
                  onRetry={handleRetrySearch}
                  isFavorite={isFavorite}
                  onToggleFavorite={toggleFavorite}
                  isInTray={isInTray}
                  onToggleTray={toggleTray}
                  trayIsFull={isFull}
                  retryBackoffMs={runtime.data?.retry_backoff_ms}
                />
              </ResizablePanel>
              <ResizableHandle className="resizable-handle" />
              <ResizablePanel
                id="workbench-inspector"
                className="resizable-panel"
                defaultSize={comparisonVisible ? 35 : 57}
                minSize={24}
              >
                <Inspector
                  record={selectedRecord}
                  activeTab={activeTab}
                  onTabChange={setActiveTab}
                  isFavorite={
                    selectedRecord !== null && isFavorite(selectedRecord)
                  }
                  onToggleFavorite={() => {
                    if (selectedRecord) toggleFavorite(selectedRecord);
                  }}
                  isInTray={selectedRecord !== null && isInTray(selectedRecord)}
                  onToggleTray={() => {
                    if (selectedRecord) toggleTray(selectedRecord);
                  }}
                  trayIsFull={isFull}
                  retryBackoffMs={runtime.data?.retry_backoff_ms}
                />
              </ResizablePanel>
              {comparisonVisible && isWide ? (
                <>
                  <ResizableHandle className="resizable-handle" />
                  <ResizablePanel
                    id="workbench-comparison"
                    className="resizable-panel"
                    defaultSize={40}
                    minSize={24}
                  >
                    <ComparisonPanel
                      tray={tray}
                      onRemove={removeFromTray}
                      onClose={closeComparison}
                    />
                  </ResizablePanel>
                </>
              ) : null}
            </Resizable>

            <ComparisonTray
              tray={tray}
              onRemove={removeFromTray}
              onCompare={openComparison}
            />
          </div>

          {!isWide ? (
            <ComparisonDrawer
              controller={drawerController}
              tray={tray}
              onRemove={removeFromTray}
              open={comparisonVisible}
              onOpenChange={setComparisonOpen}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}

export default App;
