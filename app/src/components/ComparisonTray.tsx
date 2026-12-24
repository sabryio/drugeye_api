import { GitCompare, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { TrayEntry } from "../hooks/useComparisonTray";
import type { DrugRecord } from "../rpc/contract";

interface ComparisonTrayProps {
  tray: TrayEntry[];
  onRemove: (record: DrugRecord) => void;
  onCompare: () => void;
}

export function ComparisonTray({
  tray,
  onRemove,
  onCompare,
}: ComparisonTrayProps) {
  if (tray.length === 0) return null;

  const canCompare = tray.length >= 2;

  return (
    <div className="comparison-tray" role="region" aria-label="Comparison tray">
      <div className="comparison-tray-chips">
        {tray.map((entry) => (
          <span key={entry.id} className="tray-chip">
            <span className="tray-chip-name">{entry.record.name}</span>
            <Tooltip>
              <TooltipTrigger
                type="button"
                className="tray-chip-remove"
                aria-label={`Remove ${entry.record.name} from comparison`}
                onClick={() => onRemove(entry.record)}
              >
                <X size={11} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={6}>
                Remove from tray
              </TooltipContent>
            </Tooltip>
          </span>
        ))}
        {!canCompare ? (
          <span className="tray-hint">Add one more to compare</span>
        ) : null}
      </div>
      <Tooltip>
        <TooltipTrigger
          type="button"
          className={`primary-button comparison-tray-compare${!canCompare ? " is-disabled" : ""}`}
          aria-disabled={!canCompare}
          onClick={canCompare ? onCompare : undefined}
        >
          <GitCompare size={15} aria-hidden="true" />
          Compare
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          {canCompare
            ? "Open side by side comparison"
            : "Add at least 2 medicines to compare"}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function TrayButton({
  isInTray,
  isFull,
  onToggle,
  name,
  size = 15,
}: {
  isInTray: boolean;
  isFull: boolean;
  onToggle: () => void;
  name: string;
  size?: number;
}) {
  const disabled = !isInTray && isFull;
  const label = disabled
    ? "Comparison tray is full (4 medicines maximum)"
    : isInTray
      ? `Remove ${name} from comparison tray`
      : `Add ${name} to comparison tray`;
  const tip = disabled
    ? "Tray is full — remove one to add another"
    : isInTray
      ? "Remove from comparison tray"
      : "Add to comparison tray";

  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        className={`icon-button tray-button${isInTray ? " tray-button-active" : ""}`}
        aria-label={label}
        aria-pressed={isInTray}
        aria-disabled={disabled}
        onClick={disabled ? undefined : onToggle}
      >
        <GitCompare size={size} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {tip}
      </TooltipContent>
    </Tooltip>
  );
}
