import { useEffect, useRef, useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import type { AppErrorInfo } from "../lib/api";

interface ErrorNoticeProps {
  error: AppErrorInfo;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
  retryBackoffMs?: number;
}

function RetryCountdown({ retryBackoffMs }: { retryBackoffMs: number }) {
  const initialSeconds = Math.round(retryBackoffMs / 1000);
  const [seconds, setSeconds] = useState(initialSeconds);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setSeconds(Math.round(retryBackoffMs / 1000));
  }, [retryBackoffMs]);

  useEffect(() => {
    if (seconds <= 0) return;
    intervalRef.current = setInterval(() => {
      setSeconds((s) => s - 1);
    }, 1000);
    return () => {
      if (intervalRef.current !== null) clearInterval(intervalRef.current);
    };
  }, [seconds]);

  if (seconds <= 0) {
    return <span className="retry-countdown">Retrying…</span>;
  }
  return <span className="retry-countdown">Retrying in {seconds} s…</span>;
}

/** Inline Fluent InfoBar-style error with an optional retry action. */
export function ErrorNotice({
  error,
  onRetry,
  retryLabel = "Try again",
  compact,
  retryBackoffMs,
}: ErrorNoticeProps) {
  const showCountdown =
    error.code === "UPSTREAM" &&
    retryBackoffMs !== undefined &&
    retryBackoffMs > 0;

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
        {showCountdown ? (
          <RetryCountdown retryBackoffMs={retryBackoffMs} />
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
