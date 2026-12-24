import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerHandle,
  DrawerTitle,
} from "@ui-sdk/react/drawer";
import type { DrawerController } from "@ui-sdk/react/drawer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { X } from "lucide-react";
import type { TrayEntry } from "../hooks/useComparisonTray";
import type { DrugRecord } from "../rpc/contract";

interface ComparisonDrawerProps {
  controller: DrawerController;
  tray: TrayEntry[];
  onRemove: (record: DrugRecord) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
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

export function ComparisonDrawer({
  controller,
  tray,
  onRemove,
  open,
  onOpenChange,
}: ComparisonDrawerProps) {
  return (
    <Drawer
      controller={controller}
      side="bottom"
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
    >
      <DrawerBackdrop className="drawer-backdrop" />
      <DrawerContent
        className="comparison-drawer-content"
        aria-label="Medicine comparison"
      >
        <DrawerHandle
          className="drawer-handle"
          aria-label="Resize comparison drawer"
        />
        <div className="comparison-drawer-header">
          <DrawerTitle className="panel-title">
            Comparison
            <span className="count-badge">{tray.length} medicines</span>
          </DrawerTitle>
          <DrawerClose className="icon-button" aria-label="Close comparison">
            <X size={15} aria-hidden="true" />
          </DrawerClose>
        </div>

        <div className="comparison-body comparison-drawer-body">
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
                <th scope="row">Price</th>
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
      </DrawerContent>
    </Drawer>
  );
}
