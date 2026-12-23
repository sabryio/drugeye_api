import type { ReactNode } from "react";
import { ClipboardButton } from "./ClipboardButton";

interface FactProps {
  label: string;
  children?: ReactNode;
  mono?: boolean;
  wide?: boolean;
  copyValue?: string;
  copyLabel?: string;
}

/** Label/value pair used in the inspector fact grids. */
export function Fact({
  label,
  children,
  mono,
  wide,
  copyValue,
  copyLabel,
}: FactProps) {
  const hasValue =
    children !== undefined &&
    children !== null &&
    children !== "" &&
    children !== false;

  return (
    <div className={`fact${wide ? " fact-wide" : ""}`}>
      <dt className="fact-label">{label}</dt>
      <dd className={`fact-value${mono ? " fact-mono" : ""}`}>
        {hasValue ? (
          <span className="fact-value-text">{children}</span>
        ) : (
          <span className="fact-empty">Not provided</span>
        )}
        {copyValue ? (
          <ClipboardButton
            value={copyValue}
            label={copyLabel ?? `Copy ${label.toLowerCase()}`}
          />
        ) : null}
      </dd>
    </div>
  );
}
