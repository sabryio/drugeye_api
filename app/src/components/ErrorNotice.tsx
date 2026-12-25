import { useEffect, useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import type { AppErrorInfo } from "../lib/api";
import type { RetryProgress } from "../hooks/useUpstreamRetry";

interface ErrorNoticeProps {
  error: AppErrorInfo;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
  retryProgress?: RetryProgress | null;
}

function RetryCountdown({ retryProgress }: { retryProgress: RetryProgress }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(interval);
  }, [retryProgress.receivedAt, retryProgress.delayMs]);

  const effectiveNow = Math.max(now, retryProgress.receivedAt);
  const remainingMs = Math.max(
    0,
    retryProgress.receivedAt + retryProgress.delayMs - effectiveNow,
  );
  const seconds = Math.ceil(remainingMs / 1000);

  if (seconds <= 0) {
    return <span className="retry-countdown">Retrying…</span>;
  }
  return <span className="retry-countdown">Retrying in {seconds} s…</span>;
}

export function retryErrorInfo(progress: RetryProgress): AppErrorInfo {
  return {
    code: "UPSTREAM",
    title: "SuperDrugEye did not respond",
    message: progress.message || "The upstream request failed.",
    detail: `Attempt ${progress.attempt} of ${progress.maxAttempts} failed · Retrying`,
  };
}

/** Notice shown while the Rust transport is retrying an upstream request. */
export function RetryNotice({
  progress,
  compact,
}: {
  progress: RetryProgress;
  compact?: boolean;
}) {
  return (
    <ErrorNotice
      error={retryErrorInfo(progress)}
      compact={compact}
      retryProgress={progress}
    />
  );
}

/** Inline Fluent InfoBar-style error with an optional retry action. */
export function ErrorNotice({
  error,
  onRetry,
  retryLabel = "Try again",
  compact,
  retryProgress,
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
        {retryProgress ? (
          <RetryCountdown retryProgress={retryProgress} />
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
