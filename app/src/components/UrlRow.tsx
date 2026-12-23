import { ClipboardButton } from "./ClipboardButton";

interface UrlRowProps {
  label: string;
  url: string | undefined;
}

/** A compact read-only URL row with a clipboard action. */
export function UrlRow({ label, url }: UrlRowProps) {
  if (!url) return null;
  return (
    <div className="url-row">
      <div className="url-row-copy">
        <span className="url-row-label">{label}</span>
        <span className="url-row-value" title={url}>
          {url}
        </span>
      </div>
      <ClipboardButton value={url} label={`Copy ${label.toLowerCase()}`} />
    </div>
  );
}
