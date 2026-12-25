import {
  Clock,
  Database,
  Image as ImageIcon,
  Info,
  Layers,
  Sparkles,
  X,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@ui-sdk/react/button";
import { orpc } from "../rpc/orpc";
import type { RecentSearch } from "../hooks/useRecentSearches";
import type { FavoriteRecord, FavoritesError } from "../hooks/useFavorites";
import { SEARCH_MODE_BY_VALUE } from "../lib/constants";
import { formatRelativeTime, formatNumber, hostOf } from "../lib/format";
import type { InspectorTab } from "../lib/types";
import type { DrugRecord } from "../lib/api";
import { useInspectorTab } from "../context/InspectorContext";
import { FavoritesSection } from "./FavoritesSection";

const NAV_ITEMS: ReadonlyArray<{
  value: InspectorTab;
  label: string;
  icon: typeof Info;
}> = [
  { value: "overview", label: "Overview", icon: Info },
  { value: "similars", label: "Similars", icon: Layers },
  { value: "alternatives", label: "Alternatives", icon: Sparkles },
  { value: "image", label: "Image", icon: ImageIcon },
];

interface SidebarProps {
  hasSelection: boolean;
  recent: RecentSearch[];
  onRecentSearch: (item: RecentSearch) => void;
  onClearRecent: () => void;
  favorites: FavoriteRecord[];
  storeError: FavoritesError | null;
  onSelectFavorite: (record: DrugRecord) => void;
  onRemoveFavorite: (record: DrugRecord) => void;
  isInTray: (record: DrugRecord) => boolean;
  onToggleTray: (record: DrugRecord) => void;
  trayIsFull: boolean;
}

function RuntimeCard() {
  const {
    data: info,
    status,
    error,
    refetch,
  } = useQuery(orpc.runtime_info.queryOptions());

  const host = info ? hostOf(info.base_url) : "superdrugeye.pharorg.com";

  return (
    <section className="source-card" aria-label="SuperDrugEye source">
      <div className="source-card-head">
        <span className="source-card-icon" aria-hidden="true">
          <Database size={15} />
        </span>
        <div className="source-card-headings">
          <span className="source-card-title">Live source</span>
          <span className="source-card-host" title={info?.base_url ?? host}>
            {host}
          </span>
        </div>
        <span
          className={`status-pill status-pill-${status}`}
          title={
            status === "success"
              ? "Connected to the SuperDrugEye site configuration"
              : status === "error"
                ? "The source configuration could not be loaded"
                : "Reading source configuration"
          }
        >
          <span className="status-dot" aria-hidden="true" />
          {status === "success"
            ? "Live"
            : status === "error"
              ? "Offline"
              : "Connecting"}
        </span>
      </div>

      {status === "pending" ? (
        <div className="source-skeleton" aria-hidden="true">
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line skeleton-line-short" />
        </div>
      ) : null}

      {status === "error" && error ? (
        <div className="source-error">
          <p className="source-error-text" title={error.message}>
            {error.message}
          </p>
          <Button
            type="button"
            className="secondary-button source-retry"
            onClick={() => void refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {status === "success" && info ? (
        <dl className="source-facts">
          <div className="source-fact">
            <dt>Timeout</dt>
            <dd>{formatNumber(info.timeout_ms)} ms</dd>
          </div>
          <div className="source-fact">
            <dt>Max attempts</dt>
            <dd>{info.max_attempts}</dd>
          </div>
          <div className="source-fact">
            <dt>TLS verification</dt>
            <dd>{info.verify_tls ? "On" : "Off"}</dd>
          </div>
        </dl>
      ) : null}
    </section>
  );
}

export function Sidebar({
  hasSelection,
  recent,
  onRecentSearch,
  onClearRecent,
  favorites,
  storeError,
  onSelectFavorite,
  onRemoveFavorite,
  isInTray,
  onToggleTray,
  trayIsFull,
}: SidebarProps) {
  const { activeTab, setActiveTab } = useInspectorTab();

  return (
    <aside className="sidebar">
      <nav className="sidebar-section" aria-label="Inspector sections">
        <p className="sidebar-label">Inspector</p>
        <div className="nav-list">
          {NAV_ITEMS.map(({ value, label, icon: Icon }) => {
            const selected = hasSelection && activeTab === value;
            return (
              <button
                key={value}
                type="button"
                className="nav-item"
                data-selected={selected ? "true" : undefined}
                disabled={!hasSelection}
                title={
                  hasSelection
                    ? `Open ${label} inspector`
                    : "Select a medicine from the results first"
                }
                onClick={() => setActiveTab(value)}
              >
                <Icon className="nav-icon" size={16} aria-hidden="true" />
                <span className="nav-label">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <section
        className="sidebar-section recent-section"
        aria-label="Recent searches"
      >
        <div className="sidebar-label-row">
          <p className="sidebar-label">Recent searches</p>
          {recent.length > 0 ? (
            <button
              type="button"
              className="text-button"
              onClick={onClearRecent}
              title="Clear recent searches"
            >
              <X size={12} aria-hidden="true" />
              Clear
            </button>
          ) : null}
        </div>
        {recent.length === 0 ? (
          <p className="sidebar-empty">
            Searches you run will be saved here for quick reuse.
          </p>
        ) : (
          <ul className="recent-list">
            {recent.map((item) => {
              const mode = SEARCH_MODE_BY_VALUE[item.button];
              return (
                <li key={`${item.term.toLowerCase()}:${item.button}`}>
                  <button
                    type="button"
                    className="recent-item"
                    onClick={() => onRecentSearch(item)}
                    title={`Search for "${item.term}" with ${mode.label}`}
                  >
                    <Clock
                      className="recent-icon"
                      size={14}
                      aria-hidden="true"
                    />
                    <span className="recent-term">{item.term}</span>
                    <span className="recent-mode">{mode.shortLabel}</span>
                    <span className="recent-time">
                      {formatRelativeTime(item.timestamp)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <FavoritesSection
        favorites={favorites}
        storeError={storeError}
        onSelect={onSelectFavorite}
        onRemove={onRemoveFavorite}
        isInTray={isInTray}
        onToggleTray={onToggleTray}
        trayIsFull={trayIsFull}
      />

      <div className="sidebar-spacer" />
      <RuntimeCard />
    </aside>
  );
}
