import { Info } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { orpc } from "../rpc/orpc";
import { toErrorInfo, type DrugRecord } from "../lib/api";
import {
  detailsLookupName,
  formatDescription,
  formatNumber,
  formatRelativeTime,
  parseDescription,
} from "../lib/format";
import { useUpstreamRetry } from "../hooks/useUpstreamRetry";
import { DescriptionBody } from "./DescriptionBody";
import { ErrorNotice, RetryNotice } from "./ErrorNotice";
import { Fact } from "./Fact";
import { UrlRow } from "./UrlRow";

interface OverviewTabProps {
  record: DrugRecord;
  active: boolean;
}

function DetailsSkeleton() {
  return (
    <div className="details-skeleton" aria-hidden="true">
      <div className="details-skeleton-row">
        <span className="skeleton skeleton-line skeleton-line-short" />
        <span className="skeleton skeleton-line" />
      </div>
      <div className="details-skeleton-row">
        <span className="skeleton skeleton-line skeleton-line-short" />
        <span className="skeleton skeleton-line" style={{ width: "72%" }} />
      </div>
      <span className="skeleton skeleton-paragraph" />
      <span className="skeleton skeleton-paragraph" style={{ width: "84%" }} />
    </div>
  );
}

export function OverviewTab({ record, active }: OverviewTabProps) {
  const lookupName = detailsLookupName(record);

  const detailsQuery = useQuery({
    ...orpc.get_details.queryOptions({
      input: { input: { name: lookupName } },
    }),
    enabled: active,
  });

  const retryProgress = useUpstreamRetry("get_details", detailsQuery.isFetching);

  const details = detailsQuery.data;
  const isStale = detailsQuery.isStale && detailsQuery.dataUpdatedAt > 0;

  const endpoints = [
    { label: "More page", url: record.more_url },
    { label: "Similars endpoint", url: record.similars_url },
    { label: "Alternatives endpoint", url: record.alternatives_url },
    { label: "Image URL", url: record.image_url },
    { label: "Show image page", url: record.show_image_url },
  ].filter((endpoint): endpoint is { label: string; url: string } =>
    Boolean(endpoint.url),
  );

  return (
    <div className="inspector-content">
      <section className="content-section">
        <h3 className="section-heading">Catalog record</h3>
        <dl className="fact-grid">
          <Fact label="Generic name">{record.generic}</Fact>
          <Fact label="Category">{record.category}</Fact>
          <Fact label="Manufacturer" wide>
            {record.manufacturer}
          </Fact>
          <Fact label="Price number">
            {record.price_number !== undefined
              ? record.price_number.toFixed(2)
              : undefined}
          </Fact>
          <Fact
            label="Generic code (gname)"
            mono
            copyValue={record.gname}
            copyLabel="Copy gname code"
          >
            {record.gname}
          </Fact>
          <Fact label="Image hint" wide>
            {record.image_hint}
          </Fact>
        </dl>
      </section>

      <section className="content-section">
        <div className="section-heading-row">
          <h3 className="section-heading">Full details</h3>
          <div className="section-heading-meta">
            <code className="endpoint-code" title="Details lookup key">
              passed={lookupName}
            </code>
            {isStale ? (
              <span
                className="stale-badge"
                title="Showing cached data, re-fetching in background"
              >
                Stale · {formatRelativeTime(detailsQuery.dataUpdatedAt)}
              </span>
            ) : null}
          </div>
        </div>

        {retryProgress && detailsQuery.status !== "success" ? (
          <RetryNotice progress={retryProgress} compact />
        ) : null}

        {detailsQuery.status === "pending" && !retryProgress ? (
          <DetailsSkeleton />
        ) : null}

        {detailsQuery.status === "error" &&
        detailsQuery.error &&
        !retryProgress ? (
          <ErrorNotice
            error={toErrorInfo(detailsQuery.error)}
            onRetry={() => void detailsQuery.refetch()}
            retryLabel="Retry details"
            compact
          />
        ) : null}

        {detailsQuery.status === "success" && retryProgress ? (
          <RetryNotice progress={retryProgress} compact />
        ) : null}

        {detailsQuery.status === "success" && details ? (
          details.is_empty ? (
            <div className="inline-notice">
              <Info size={15} aria-hidden="true" />
              <div>
                <p className="inline-notice-title">
                  SuperDrugEye returned an empty details table
                </p>
                <p className="inline-notice-text">
                  This can happen for records without a populated "More" page.
                  The lookup still ran against{" "}
                  <span className="inline-code">{details.source_url}</span> (
                  {formatNumber(details.raw_html_length)} characters of HTML).
                </p>
              </div>
            </div>
          ) : (
            <dl className="fact-grid">
              <Fact label="Details name">{details.name}</Fact>
              <Fact label="Details price">{details.price}</Fact>
              <Fact label="Price number">
                {details.price_number !== undefined
                  ? details.price_number.toFixed(2)
                  : undefined}
              </Fact>
              <Fact label="Category">{details.category}</Fact>
              <Fact
                label="Description"
                wide
                copyValue={
                  formatDescription(details.description).join("\n\n") ||
                  undefined
                }
                copyLabel="Copy description"
              >
                <DescriptionBody
                  sections={parseDescription(details.description)}
                />
              </Fact>
              <Fact
                label="Source URL"
                wide
                mono
                copyValue={details.source_url}
                copyLabel="Copy details source URL"
              >
                {details.source_url}
              </Fact>
              <Fact label="Raw HTML length">
                {formatNumber(details.raw_html_length)} characters
              </Fact>
            </dl>
          )
        ) : null}
      </section>

      {endpoints.length > 0 ? (
        <section className="content-section">
          <h3 className="section-heading">Record endpoints</h3>
          <div className="url-list">
            {endpoints.map((endpoint) => (
              <UrlRow
                key={endpoint.label}
                label={endpoint.label}
                url={endpoint.url}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
