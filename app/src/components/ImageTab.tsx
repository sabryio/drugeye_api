import { useMemo, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  Image as ImageIcon,
  Tag,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { orpc } from "../rpc/orpc";
import { toErrorInfo, type DrugRecord } from "../lib/api";
import { useUpstreamRetry } from "../hooks/useUpstreamRetry";
import { EmptyState } from "./EmptyState";
import { ErrorNotice, RetryNotice } from "./ErrorNotice";
import { Fact } from "./Fact";
import { ImagePreview } from "./ImagePreview";
import { UrlRow } from "./UrlRow";

interface ImageTabProps {
  record: DrugRecord;
  active: boolean;
}

export function ImageTab({ record, active }: ImageTabProps) {
  const [checkExists, setCheckExists] = useState(false);
  const code = record.gname?.trim() ?? "";

  const imageQuery = useQuery({
    ...orpc.get_image_info.queryOptions({
      input: { input: { gname: code, check_exists: checkExists } },
    }),
    enabled: active && Boolean(code),
  });

  const retryProgress = useUpstreamRetry("get_image_info", imageQuery.isFetching);

  const info = imageQuery.data;
  const sourceCount = useMemo(() => {
    if (!info) return 0;
    return new Set(
      [info.rendered_src, info.image_url].filter((value): value is string =>
        Boolean(value),
      ),
    ).size;
  }, [info]);

  if (!code) {
    return (
      <div className="inspector-content">
        <EmptyState
          icon={Tag}
          title="No generic code on this record"
          description="Product image details are keyed by a gname code. Pick a record that includes one, such as a result from the G search."
          compact
        />
      </div>
    );
  }

  return (
    <div className="inspector-content">
      <div className="image-toolbar">
        <Field className="switch-field">
          <div className="switch-field-copy">
            <FieldLabel className="switch-field-label">
              Check file exists
            </FieldLabel>
            <FieldDescription className="switch-field-description">
              Ask SuperDrugEye to probe whether the image file is present on the
              server. This can add a round trip.
            </FieldDescription>
          </div>
          <Switch
            className="switch"
            checked={checkExists}
            onCheckedChange={(checked) => setCheckExists(checked)}
          >
            <SwitchThumb className="switch-thumb" />
          </Switch>
        </Field>
      </div>

      {retryProgress && imageQuery.status !== "success" ? (
        <RetryNotice progress={retryProgress} compact />
      ) : null}

      {imageQuery.status === "pending" && !retryProgress ? (
        <div className="image-loading" aria-hidden="true">
          <div className="image-frame image-frame-loading">
            <span className="skeleton skeleton-image" />
          </div>
          <div className="details-skeleton">
            <div className="details-skeleton-row">
              <span className="skeleton skeleton-line skeleton-line-short" />
              <span
                className="skeleton skeleton-line"
                style={{ width: "58%" }}
              />
            </div>
            <div className="details-skeleton-row">
              <span className="skeleton skeleton-line skeleton-line-short" />
              <span
                className="skeleton skeleton-line"
                style={{ width: "42%" }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {imageQuery.status === "error" &&
      imageQuery.error &&
      !retryProgress ? (
        <ErrorNotice
          error={toErrorInfo(imageQuery.error)}
          onRetry={() => void imageQuery.refetch()}
          retryLabel="Retry image info"
          compact
        />
      ) : null}

      {imageQuery.status === "success" && retryProgress ? (
        <RetryNotice progress={retryProgress} compact />
      ) : null}

      {imageQuery.status === "success" && info ? (
        <div className="image-result">
          <ImagePreview info={info} alt={`Product image for ${record.name}`} />

          <dl className="fact-grid image-facts">
            <Fact label="Existence">
              {info.exists === true ? (
                <span className="status-badge status-badge-success">
                  <CircleCheck size={13} aria-hidden="true" />
                  Present on server
                </span>
              ) : info.exists === false ? (
                <span className="status-badge status-badge-warning">
                  <CircleAlert size={13} aria-hidden="true" />
                  File not found
                </span>
              ) : (
                <span className="status-badge status-badge-neutral">
                  <ImageIcon size={13} aria-hidden="true" />
                  Not checked
                </span>
              )}
            </Fact>
            <Fact
              label="Image name"
              mono
              copyValue={info.image_name}
              copyLabel="Copy image name"
            >
              {info.image_name}
            </Fact>
            <Fact
              label="Generic code (gname)"
              mono
              copyValue={info.gname}
              copyLabel="Copy gname code"
            >
              {info.gname}
            </Fact>
            <Fact label="Preview sources">
              {sourceCount > 0
                ? `${sourceCount} ${sourceCount === 1 ? "source" : "sources"} returned`
                : "None returned"}
            </Fact>
          </dl>

          <div className="url-list image-urls">
            <UrlRow label="Image URL" url={info.image_url} />
            <UrlRow label="Show image page" url={info.show_image_url} />
            {info.rendered_src ? (
              <UrlRow label="Rendered source" url={info.rendered_src} />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
