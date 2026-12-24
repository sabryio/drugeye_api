import {
  Clock,
  Database,
  Image as ImageIcon,
  Info,
  Layers,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import type { ResourceResult } from "../hooks/useResource";
import type { RecentSearch } from "../hooks/useRecentSearches";
import type { FavoriteRecord, FavoritesError } from "../hooks/useFavorites";
import { SEARCH_MODE_BY_VALUE } from "../lib/constants";
import { formatRelativeTime, formatNumber, hostOf } from "../lib/format";
import type { InspectorTab } from "../lib/types";
import type { RuntimeInfo, DrugRecord } from "../lib/api";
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
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  hasSelection: boolean;
  recent: RecentSearch[];
  onRecentSearch: (item: RecentSearch) => void;
  onClearRecent: () => void;
  runtime: ResourceResult<RuntimeInfo>;
  favorites: FavoriteRecord[];
  storeError: FavoritesError | null;
  onSelectFavorite: (record: DrugRecord) => void;
  onRemoveFavorite: (record: DrugRecord) => void;
}

function RuntimeCard({ runtime }: { runtime: ResourceResult<RuntimeInfo> }) {
  const info = runtime.data;
  const host = info ? hostOf(info.base_url) : "drugeye.pharorg.com";

  return (
    <section className="source-card" aria-label="DrugEye source">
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
          className={`status-pill status-pill-${runtime.status}`}
          title={
            runtime.status === "success"
              ? "Connected to the DrugEye site configuration"
              : runtime.status === "error"
                ? "The source configuration could not be loaded"
                : "Reading source configuration"
          }
        >
          <span className="status-dot" aria-hidden="true" />
          {runtime.status === "success"
            ? "Live"
            : runtime.status === "error"
              ? "Offline"
              : "Connecting"}
        </span>
      </div>

      {runtime.status === "loading" ? (
        <div className="source-skeleton" aria-hidden="true">
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line skeleton-line-short" />
        </div>
      ) : null}

      {runtime.status === "error" && runtime.error ? (
        <div className="source-error">
          <p className="source-error-text" title={runtime.error.message}>
            {runtime.error.message}
          </p>
          <Button
            type="button"
            className="secondary-button source-retry"
            onClick={runtime.retry}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {runtime.status === "success" && info ? (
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
  activeTab,
  onTabChange,
  hasSelection,
  recent,
  onRecentSearch,
  onClearRecent,
  runtime,
  favorites,
  storeError,
  onSelectFavorite,
  onRemoveFavorite,
}: SidebarProps) {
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
                onClick={() => onTabChange(value)}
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
                    title={`Search for “${item.term}” with ${mode.label}`}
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
      />

      <div className="sidebar-spacer" />
      <RuntimeCard runtime={runtime} />
    </aside>
  );
}
