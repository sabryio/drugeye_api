import { useEffect, useMemo, useState } from "react";
import { ImageOff } from "lucide-react";
import type { ImageInfo } from "../lib/api";
import { hostOf } from "../lib/format";

interface ImagePreviewProps {
  info: ImageInfo;
  alt?: string;
}

/**
 * Renders the product image from the best available source, falling back to
 * the direct catalog URL when the rendered `src` fails to load.
 */
export function ImagePreview({ info, alt }: ImagePreviewProps) {
  const sources = useMemo(() => {
    const candidates = [info.rendered_src, info.image_url].filter(
      (value): value is string => Boolean(value),
    );
    return Array.from(new Set(candidates));
  }, [info.rendered_src, info.image_url]);

  const [stage, setStage] = useState(0);

  useEffect(() => {
    setStage(0);
  }, [sources]);

  const src = sources[stage];
  const failed = sources.length > 0 && stage >= sources.length;
  const host = hostOf(src);

  if (!src) {
    return (
      <div className="image-frame image-frame-empty">
        <ImageOff size={28} strokeWidth={1.5} aria-hidden="true" />
        <span className="image-frame-empty-title">
          {failed ? "Preview unavailable" : "No image URL returned"}
        </span>
        <span className="image-frame-empty-text">
          {failed
            ? "The image host did not return a preview. Copy an image URL below to inspect it directly."
            : "DrugEye did not include a rendered image source or direct image URL."}
        </span>
      </div>
    );
  }

  return (
    <figure className="image-preview">
      <div className="image-frame">
        <img
          key={src}
          className="image-preview-img"
          src={src}
          alt={
            alt ??
            `Product image for ${info.image_name || "this medicine"}`
          }
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setStage((current) => current + 1)}
        />
        {host ? (
          <figcaption className="image-preview-host" title={src}>
            {host}
          </figcaption>
        ) : null}
      </div>
    </figure>
  );
}
