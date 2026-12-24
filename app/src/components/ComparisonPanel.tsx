import { X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { TrayEntry } from "../hooks/useComparisonTray";
import type { DrugRecord } from "../rpc/contract";

interface ComparisonPanelProps {
  tray: TrayEntry[];
  onRemove: (record: DrugRecord) => void;
  onClose: () => void;
}

function ComparisonCell({
  value,
}: {
  value: string | number | undefined | null;
}) {
  if (value === undefined || value === null || value === "") {
    return <span className="comparison-empty">—</span>;
  }
  return <span>{String(value)}</span>;
}

export function ComparisonPanel({
  tray,
  onRemove,
  onClose,
}: ComparisonPanelProps) {
  return (
    <section
      className="panel comparison-panel"
      aria-label="Medicine comparison"
    >
      <header className="panel-header comparison-header">
        <div className="panel-title-row">
          <h2 className="panel-title">Comparison</h2>
          <span className="count-badge">{tray.length} medicines</span>
          <Tooltip>
            <TooltipTrigger
              type="button"
              className="icon-button comparison-close"
              aria-label="Close comparison"
              onClick={onClose}
            >
              <X size={15} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>
              Close comparison
            </TooltipContent>
          </Tooltip>
        </div>
      </header>

      <div className="comparison-body">
        <table
          className="comparison-table"
          aria-label="Side by side medicine comparison"
        >
          <thead>
            <tr>
              <th className="comparison-row-label" scope="col">
                Field
              </th>
              {tray.map((entry) => (
                <th
                  key={entry.id}
                  className="comparison-col-header"
                  scope="col"
                >
                  <span className="comparison-col-name">
                    {entry.record.name}
                  </span>
                  <Tooltip>
                    <TooltipTrigger
                      type="button"
                      className="icon-button comparison-col-remove"
                      aria-label={`Remove ${entry.record.name} from comparison`}
                      onClick={() => onRemove(entry.record)}
                    >
                      <X size={12} aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      Remove from comparison
                    </TooltipContent>
                  </Tooltip>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Price (EGP)</th>
              {tray.map((e) => (
                <td key={e.id}>
                  <ComparisonCell value={e.record.price} />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Generic</th>
              {tray.map((e) => (
                <td key={e.id}>
                  <ComparisonCell value={e.record.generic} />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Category</th>
              {tray.map((e) => (
                <td key={e.id}>
                  <ComparisonCell value={e.record.category} />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Manufacturer</th>
              {tray.map((e) => (
                <td key={e.id}>
                  <ComparisonCell value={e.record.manufacturer} />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Similars</th>
              {tray.map((e) => (
                <td key={e.id}>
                  {e.record.gname !== undefined ? (
                    <span className="comparison-available">Available</span>
                  ) : (
                    <span className="comparison-empty">—</span>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Alternatives</th>
              {tray.map((e) => (
                <td key={e.id}>
                  {e.record.gname !== undefined ? (
                    <span className="comparison-available">Available</span>
                  ) : (
                    <span className="comparison-empty">—</span>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
