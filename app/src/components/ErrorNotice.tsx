import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import type { AppErrorInfo } from "../lib/api";

interface ErrorNoticeProps {
  error: AppErrorInfo;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
}

/** Inline Fluent InfoBar-style error with an optional retry action. */
export function ErrorNotice({
  error,
  onRetry,
  retryLabel = "Try again",
  compact,
}: ErrorNoticeProps) {
  return (
    <div
      className={`error-notice${compact ? " error-notice-compact" : ""}`}
      role="alert"
    >
      <TriangleAlert
        className="error-notice-icon"
        size={18}
        aria-hidden="true"
      />
      <div className="error-notice-content">
        <p className="error-notice-title">{error.title}</p>
        <p className="error-notice-message">{error.message}</p>
        {error.detail ? (
          <p className="error-notice-detail">{error.detail}</p>
        ) : null}
        {onRetry ? (
          <div className="error-notice-actions">
            <Button
              className="secondary-button error-retry-button"
              type="button"
              onClick={onRetry}
            >
              <RefreshCw size={13} aria-hidden="true" />
              {retryLabel}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
