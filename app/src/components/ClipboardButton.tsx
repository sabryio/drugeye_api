import { useEffect, useRef, useState } from "react";
import { Check, CircleX, Copy } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import { copyText } from "../lib/clipboard";

interface ClipboardButtonProps {
  value: string | undefined;
  /** Accessible name, also used as the tooltip while idle. */
  label: string;
  className?: string;
}

/** Small icon button that copies a value and confirms the result in a tooltip. */
export function ClipboardButton({
  value,
  label,
  className,
}: ClipboardButtonProps) {
  const [outcome, setOutcome] = useState<"idle" | "copied" | "failed">("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  if (!value) return null;

  const resetLater = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOutcome("idle"), 1600);
  };

  const handleClick = async () => {
    const ok = await copyText(value);
    setOutcome(ok ? "copied" : "failed");
    resetLater();
  };

  const tip =
    outcome === "copied"
      ? "Copied"
      : outcome === "failed"
        ? "Copy failed"
        : label;

  return (
    <Tooltip closeOnPress={false}>
      <TooltipTrigger
        type="button"
        className={`icon-button clipboard-button${outcome === "copied" ? " is-copied" : ""}${className ? ` ${className}` : ""}`}
        aria-label={tip}
        onClick={handleClick}
      >
        {outcome === "copied" ? (
          <Check size={14} aria-hidden="true" />
        ) : outcome === "failed" ? (
          <CircleX size={14} aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {tip}
      </TooltipContent>
    </Tooltip>
  );
}
