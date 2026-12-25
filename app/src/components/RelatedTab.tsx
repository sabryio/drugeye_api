import { Layers, SearchX, Sparkles, Tag } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { orpc } from "../rpc/orpc";
import { toErrorInfo, type DrugRecord } from "../lib/api";
import { formatNumber, formatRelativeTime, recordKey } from "../lib/format";
import { useUpstreamRetry } from "../hooks/useUpstreamRetry";
import { EmptyState } from "./EmptyState";
import { ErrorNotice, RetryNotice } from "./ErrorNotice";

type RelatedKind = "similars" | "alternatives";

interface RelatedTabProps {
  kind: RelatedKind;
  gname: string | undefined;
  active: boolean;
}

const KIND_COPY: Record<
  RelatedKind,
  {
    icon: typeof Layers;
    description: string;
    endpointSuffix: string;
    emptyTitle: string;
    emptyDescription: string;
    errorRetry: string;
  }
> = {
  similars: {
    icon: Layers,
    description:
      "Other medicines in the same generic group. SuperDrugEye serves these from a fresh session each attempt.",
    endpointSuffix: "geno",
    emptyTitle: "No similar medicines",
    emptyDescription:
      "SuperDrugEye returned no similar records for this generic code. Some groups simply have no linked products.",
    errorRetry: "Retry similars",
  },
  alternatives: {
    icon: Sparkles,
    description:
      "Alternative products linked to this generic code. The site may return a larger set than similars.",
    endpointSuffix: "alto",
    emptyTitle: "No alternatives",
    emptyDescription:
      "SuperDrugEye returned no alternative records for this generic code.",
    errorRetry: "Retry alternatives",
  },
};

function RelatedSkeleton() {
  return (
    <div className="related-skeleton" aria-hidden="true">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="result-skeleton-row related-skeleton-row" key={index}>
          <span className="skeleton skeleton-index" />
          <span className="result-skeleton-copy">
            <span
              className="skeleton skeleton-line"
              style={{ width: `${48 + ((index * 19) % 38)}%` }}
            />
            <span className="skeleton skeleton-line skeleton-line-short" />
          </span>
          <span className="skeleton skeleton-price" />
        </div>
      ))}
    </div>
  );
}

function RelatedRecordRow({
  record,
  index,
}: {
  record: DrugRecord;
  index: number;
}) {
  const metaParts = [record.generic, record.manufacturer].filter(Boolean);
  return (
    <li className="related-item">
      <span className="related-index" aria-hidden="true">
        {String(index + 1).padStart(2, "0")}
      </span>
      <div className="related-main">
        <span className="related-name">{record.name}</span>
        {metaParts.length > 0 ? (
          <span className="related-meta">{metaParts.join(" · ")}</span>
        ) : null}
        {record.category ? (
          <span className="related-tags">
            <span className="tag">{record.category}</span>
          </span>
        ) : null}
      </div>
      {record.price ? (
        <span className="price-pill related-price">{record.price}</span>
      ) : null}
    </li>
  );
}

export function RelatedTab({ kind, gname, active }: RelatedTabProps) {
  const code = gname?.trim() ?? "";
  const copy = KIND_COPY[kind];
  const Icon = copy.icon;

  const similarsQuery = useQuery({
    ...orpc.get_similars.queryOptions({ input: { input: { gname: code } } }),
    enabled: active && kind === "similars" && Boolean(code),
  });

  const alternativesQuery = useQuery({
    ...orpc.get_alternatives.queryOptions({
      input: { input: { gname: code } },
    }),
    enabled: active && kind === "alternatives" && Boolean(code),
  });

  const resource = kind === "similars" ? similarsQuery : alternativesQuery;
  const isStale = resource.isStale && resource.dataUpdatedAt > 0;
  const retryProgress = useUpstreamRetry(
    kind === "similars" ? "get_similars" : "get_alternatives",
    resource.isFetching,
  );

  if (!code) {
    return (
      <div className="inspector-content">
        <EmptyState
          icon={Tag}
          title="No generic code on this record"
          description="This search result has no gname code, so SuperDrugEye cannot look up similar medicines or alternatives for it."
          compact
        />
      </div>
    );
  }

  const records = resource.data?.records ?? [];

  return (
    <div className="inspector-content">
      <div className="related-summary">
        <div className="related-summary-copy">
          <div className="related-summary-title-row">
            <Icon size={15} aria-hidden="true" />
            <span className="related-summary-title">
              {kind === "similars"
                ? "Same generic group"
                : "Alternative products"}
            </span>
            <code className="endpoint-code">
              ?gname={code}
              {copy.endpointSuffix}
            </code>
          </div>
          <p className="related-description">{copy.description}</p>
        </div>
        {resource.status === "success" ? (
          <span className="count-badge">
            {formatNumber(records.length)}{" "}
            {records.length === 1 ? "record" : "records"}
          </span>
        ) : null}
        {isStale ? (
          <span
            className="stale-badge"
            title="Showing cached data, re-fetching in background"
          >
            Stale · {formatRelativeTime(resource.dataUpdatedAt)}
          </span>
        ) : null}
      </div>

      {retryProgress && resource.status !== "success" ? (
        <RetryNotice progress={retryProgress} compact />
      ) : null}

      {resource.status === "pending" && !retryProgress ? (
        <RelatedSkeleton />
      ) : null}

      {resource.status === "error" && resource.error && !retryProgress ? (
        <ErrorNotice
          error={toErrorInfo(resource.error)}
          onRetry={() => void resource.refetch()}
          retryLabel={copy.errorRetry}
          compact
        />
      ) : null}

      {resource.status === "success" && retryProgress ? (
        <RetryNotice progress={retryProgress} compact />
      ) : null}

      {resource.status === "success" && records.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={copy.emptyTitle}
          description={copy.emptyDescription}
          compact
        />
      ) : null}

      {resource.status === "success" && records.length > 0 ? (
        <ul
          className="related-list"
          aria-label={copy.emptyTitle.replace("No ", "")}
        >
          {records.map((record, index) => (
            <RelatedRecordRow
              key={`${recordKey(record)}:${index}`}
              record={record}
              index={index}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
