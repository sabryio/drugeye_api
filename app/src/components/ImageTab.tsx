import { useMemo, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  Image as ImageIcon,
  Tag,
} from "lucide-react";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { api, type DrugRecord } from "../lib/api";
import { useResource } from "../hooks/useResource";
import { EmptyState } from "./EmptyState";
import { ErrorNotice } from "./ErrorNotice";
import { Fact } from "./Fact";
import { ImagePreview } from "./ImagePreview";
import { UrlRow } from "./UrlRow";

interface ImageTabProps {
  record: DrugRecord;
  active: boolean;
  retryBackoffMs?: number;
}

export function ImageTab({ record, active, retryBackoffMs }: ImageTabProps) {
  const [checkExists, setCheckExists] = useState(false);
  const code = record.gname?.trim() ?? "";

  const resource = useResource(
    code ? `image:${code}:${checkExists ? "probe" : "quick"}` : null,
    active && Boolean(code),
    () => api.getImageInfo(code, checkExists),
  );

  const info = resource.data;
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
              Ask DrugEye to probe whether the image file is present on the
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

      {resource.status === "loading" ? (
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

      {resource.status === "error" && resource.error ? (
        <ErrorNotice
          error={resource.error}
          onRetry={resource.retry}
          retryLabel="Retry image info"
          compact
          retryBackoffMs={retryBackoffMs}
        />
      ) : null}

      {resource.status === "success" && info ? (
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
