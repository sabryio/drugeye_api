import { useCallback, useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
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
import { orpc } from "./rpc/orpc";
import { ComparisonDrawer } from "./components/ComparisonDrawer";
import { ComparisonPanel } from "./components/ComparisonPanel";
import { ComparisonTray } from "./components/ComparisonTray";
import { Inspector } from "./components/Inspector";
import { ResultsPanel } from "./components/ResultsPanel";
import { SearchBar } from "./components/SearchBar";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { useFavorites } from "./hooks/useFavorites";
import { useComparisonTray } from "./hooks/useComparisonTray";
import { SearchProvider, useSearch } from "./context/SearchContext";
import { InspectorProvider } from "./context/InspectorContext";
import { useTheme } from "./hooks/useTheme";
import { useWindowSize } from "./hooks/useWindowSize";
import { useWindowReveal } from "./hooks/useWindowReveal";
import { detailsLookupName, recordMatches } from "./lib/format";
import type { DrugRecord } from "./lib/api";

const SEARCH_INPUT_ID = "superdrugeye-search";
const WIDE_LAYOUT_MIN_WIDTH = 1280;

function AppShell() {
  const queryClient = useQueryClient();
  const drawerRef = useRef<DrawerController | null>(null);

  const {
    term,
    setTerm,
    mode,
    setMode,
    search,
    selectedRecord,
    resultEntries,
    selectedValue,
    pending,
    recent,
    performSearch,
    handleSelect,
    selectRecord,
    handleRecent,
    handleExample,
    handleRetrySearch,
    clearRecent,
  } = useSearch();

  const { theme, toggleTheme } = useTheme();
  const { favorites, add, remove, isFavorite, storeError } = useFavorites();
  const { tray, addToTray, removeFromTray, isFull, isInTray } =
    useComparisonTray();
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const { width } = useWindowSize();
  const isWide = width >= WIDE_LAYOUT_MIN_WIDTH;
  useWindowReveal();

  if (drawerRef.current === null) {
    drawerRef.current = createDrawerController();
  }
  const drawerController = drawerRef.current;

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
      if (entry) {
        handleSelect(entry.id);
      } else {
        selectRecord(record);
      }
    },
    [resultEntries, handleSelect, selectRecord],
  );

  const openComparison = useCallback(() => {
    if (tray.length < 2) return;
    setComparisonOpen(true);
  }, [tray.length, setComparisonOpen]);

  const closeComparison = useCallback(() => {
    setComparisonOpen(false);
  }, [setComparisonOpen]);

  useEffect(() => {
    if (tray.length === 0) closeComparison();
  }, [tray.length, closeComparison]);

  // Prefetch details, similars, and alternatives when a record is selected.
  useEffect(() => {
    if (!selectedRecord) return;

    const name = detailsLookupName(selectedRecord);
    const gname = selectedRecord.gname?.trim() ?? "";

    void queryClient.prefetchQuery(
      orpc.get_details.queryOptions({ input: { input: { name } } }),
    );

    if (gname) {
      void queryClient.prefetchQuery(
        orpc.get_similars.queryOptions({ input: { input: { gname } } }),
      );
      void queryClient.prefetchQuery(
        orpc.get_alternatives.queryOptions({ input: { input: { gname } } }),
      );
    }
  }, [selectedRecord, queryClient]);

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

  const comparisonVisible = comparisonOpen && tray.length >= 2;

  return (
    <div className="app-frame">
      <TitleBar />
      <div className="app-shell">
        <Sidebar
          hasSelection={selectedRecord !== null}
          recent={recent}
          onRecentSearch={handleRecent}
          onClearRecent={clearRecent}
          favorites={favorites}
          storeError={storeError}
          onSelectFavorite={handleSelectFavorite}
          onRemoveFavorite={remove}
          isInTray={isInTray}
          onToggleTray={toggleTray}
          trayIsFull={isFull}
        />

        <main className="main">
          <header className="topbar">
            <div className="topbar-title">
              <h1>Explorer</h1>
              <span className="topbar-sub">
                Search SuperDrugEye and inspect medicines side by side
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
              autoSaveId="superdrugeye.workbenchLayout"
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
                  isStale={search.isStale}
                  dataUpdatedAt={search.dataUpdatedAt}
                  isFetching={search.isFetching}
                  entries={resultEntries}
                  selectedValue={selectedValue}
                  onSelect={handleSelect}
                  onRetry={handleRetrySearch}
                  isFavorite={isFavorite}
                  onToggleFavorite={toggleFavorite}
                  isInTray={isInTray}
                  onToggleTray={toggleTray}
                  trayIsFull={isFull}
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

export default function App() {
  return (
    <SearchProvider>
      <InspectorProvider>
        <AppShell />
      </InspectorProvider>
    </SearchProvider>
  );
}
