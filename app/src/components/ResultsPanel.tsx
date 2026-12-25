import { Check, LoaderCircle, ScanSearch, SearchX } from "lucide-react";
import {
  Listbox,
  ListboxItem,
  ListboxItemIndicator,
} from "@ui-sdk/react/listbox";
import { useQuery } from "@tanstack/react-query";
import { orpc } from "../rpc/orpc";
import type {
  AppErrorInfo,
  DrugRecord,
  SearchButton,
  SearchOutput,
} from "../lib/api";
import { SEARCH_MODE_BY_VALUE } from "../lib/constants";
import { formatNumber } from "../lib/format";
import type { SearchPhase } from "../lib/types";
import { EmptyState } from "./EmptyState";
import { ErrorNotice } from "./ErrorNotice";
import { StarButton } from "./FavoritesSection";
import { TrayButton } from "./ComparisonTray";

export interface ResultEntry {
  id: string;
  record: DrugRecord;
}

interface ResultsPanelProps {
  phase: SearchPhase;
  output: SearchOutput | null;
  query: { term: string; button: SearchButton } | null;
  error: AppErrorInfo | null;
  entries: ResultEntry[];
  selectedValue: string | null;
  onSelect: (value: string | null) => void;
  onRetry: () => void;
  isFavorite: (record: DrugRecord) => boolean;
  onToggleFavorite: (record: DrugRecord) => void;
  isInTray: (record: DrugRecord) => boolean;
  onToggleTray: (record: DrugRecord) => void;
  trayIsFull: boolean;
}

function ResultsSkeleton() {
  return (
    <div className="results-skeleton" aria-hidden="true">
      {Array.from({ length: 7 }, (_, index) => (
        <div className="result-skeleton-row" key={index}>
          <span className="skeleton skeleton-index" />
          <span className="result-skeleton-copy">
            <span
              className="skeleton skeleton-line"
              style={{ width: `${52 + ((index * 17) % 34)}%` }}
            />
            <span className="skeleton skeleton-line skeleton-line-short" />
          </span>
          <span className="skeleton skeleton-price" />
        </div>
      ))}
    </div>
  );
}

function emptyResultCopy(mode: SearchButton, term: string) {
  switch (mode) {
    case "help":
      return {
        title: "Help has no result table",
        description:
          "The Help button opens SuperDrugEye's help page, which does not contain catalog rows. Switch to Search or G to look up medicines.",
      };
    case "ex":
    case "p":
      return {
        title: "No matches from this button",
        description: `This undocumented button returned no records for "${term}". It is often empty in live checks — try Search or G for wider coverage.`,
      };
    case "ph":
      return {
        title: "No matches from PH",
        description: `PH returned no matching records for "${term}". It is undocumented and may return unrelated items — try Search or G instead.`,
      };
    case "g":
      return {
        title: "No generic matches",
        description: `G found no generic-name records for "${term}". Check the spelling or try the default Search button.`,
      };
    default:
      return {
        title: "No medicines found",
        description: `SuperDrugEye returned no records for "${term}" with the Search button. Check the spelling, try a brand name, or switch to G for a generic lookup.`,
      };
  }
}

export function ResultsPanel({
  phase,
  output,
  query,
  error,
  entries,
  selectedValue,
  onSelect,
  onRetry,
  isFavorite,
  onToggleFavorite,
  isInTray,
  onToggleTray,
  trayIsFull,
}: ResultsPanelProps) {
  const { data: runtimeInfo } = useQuery(orpc.runtime_info.queryOptions());
  const retryBackoffMs = runtimeInfo?.retry_backoff_ms;

  const mode = output
    ? SEARCH_MODE_BY_VALUE[output.button]
    : query
      ? SEARCH_MODE_BY_VALUE[query.button]
      : null;
  const term = output?.term ?? query?.term ?? "";

  let subtitle = "Search to load catalog records";
  if (phase === "loading" && query) {
    subtitle = `Searching "${query.term}" with ${SEARCH_MODE_BY_VALUE[query.button].label}…`;
  } else if (phase === "success" && output) {
    subtitle = `"${output.term}" · ${mode?.label ?? output.button}`;
  } else if (phase === "error" && query) {
    subtitle = `"${query.term}" · ${SEARCH_MODE_BY_VALUE[query.button].label}`;
  }

  const count = phase === "success" && output ? output.records.length : null;

  return (
    <section className="panel results-panel" aria-label="Search results">
      <header className="panel-header results-header">
        <div className="panel-title-row">
          <div className="results-title-wrap">
            <h2 className="panel-title">Results</h2>
            {phase === "loading" ? (
              <LoaderCircle
                className="spin panel-title-spinner"
                size={14}
                aria-label="Loading results"
              />
            ) : null}
          </div>
          {count !== null ? (
            <span className="count-badge" aria-label={`${count} records`}>
              {formatNumber(count)} {count === 1 ? "record" : "records"}
            </span>
          ) : null}
        </div>
        <p className="panel-subtitle" title={subtitle}>
          {subtitle}
        </p>
      </header>

      <div className="results-body">
        {phase === "idle" ? (
          <EmptyState
            icon={ScanSearch}
            title="Start exploring"
            description="Search a medicine to inspect its catalog record, generic alternatives, and product image."
          />
        ) : null}

        {phase === "loading" ? <ResultsSkeleton /> : null}

        {phase === "error" && error ? (
          <div className="results-state-pad">
            <ErrorNotice
              error={error}
              onRetry={onRetry}
              retryLabel="Retry search"
              retryBackoffMs={retryBackoffMs}
            />
          </div>
        ) : null}

        {phase === "success" && output && entries.length === 0
          ? (() => {
              const copy = emptyResultCopy(output.button, output.term);
              return (
                <EmptyState
                  icon={SearchX}
                  title={copy.title}
                  description={copy.description}
                />
              );
            })()
          : null}

        {phase === "success" && entries.length > 0 ? (
          <Listbox
            className="results-listbox"
            aria-label={`Results for ${term}`}
            value={selectedValue}
            onValueChange={(value) => onSelect(value)}
          >
            {entries.map((entry, index) => {
              const { record } = entry;
              const metaParts = [record.generic, record.manufacturer].filter(
                Boolean,
              );
              return (
                <ListboxItem
                  key={entry.id}
                  className="result-item"
                  value={entry.id}
                >
                  <span className="result-index" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="result-main">
                    <span className="result-name">{record.name}</span>
                    {metaParts.length > 0 ? (
                      <span className="result-meta">
                        {metaParts.join(" · ")}
                      </span>
                    ) : null}
                    <span className="result-tags">
                      {record.category ? (
                        <span className="tag">{record.category}</span>
                      ) : null}
                      {record.gname ? (
                        <span className="tag tag-code">
                          gname {record.gname}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="result-side">
                    {record.price ? (
                      <span className="price-pill">{record.price}</span>
                    ) : null}
                    <StarButton
                      isFavorite={isFavorite(record)}
                      onToggle={() => onToggleFavorite(record)}
                      name={record.name}
                      size={14}
                    />
                    <TrayButton
                      isInTray={isInTray(record)}
                      isFull={trayIsFull}
                      onToggle={() => onToggleTray(record)}
                      name={record.name}
                      size={14}
                    />
                    <ListboxItemIndicator className="result-check">
                      <Check size={14} aria-hidden="true" />
                    </ListboxItemIndicator>
                  </span>
                </ListboxItem>
              );
            })}
          </Listbox>
        ) : null}
      </div>
    </section>
  );
}
