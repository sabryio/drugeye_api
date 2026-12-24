import { Image as ImageIcon, Info, Layers, Pill, Sparkles } from "lucide-react";
import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@ui-sdk/react/tabs";
import type { DrugRecord } from "../lib/api";
import { isInspectorTab, type InspectorTab } from "../lib/types";
import { EmptyState } from "./EmptyState";
import { ImageTab } from "./ImageTab";
import { OverviewTab } from "./OverviewTab";
import { RelatedTab } from "./RelatedTab";
import { StarButton } from "./FavoritesSection";
import { TrayButton } from "./ComparisonTray";

const INSPECTOR_TABS: ReadonlyArray<{
  value: InspectorTab;
  label: string;
  icon: typeof Info;
}> = [
  { value: "overview", label: "Overview", icon: Info },
  { value: "similars", label: "Similars", icon: Layers },
  { value: "alternatives", label: "Alternatives", icon: Sparkles },
  { value: "image", label: "Image", icon: ImageIcon },
];

interface InspectorProps {
  record: DrugRecord | null;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  isInTray: boolean;
  onToggleTray: () => void;
  trayIsFull: boolean;
  retryBackoffMs?: number;
}

export function Inspector({
  record,
  activeTab,
  onTabChange,
  isFavorite,
  onToggleFavorite,
  isInTray,
  onToggleTray,
  trayIsFull,
  retryBackoffMs,
}: InspectorProps) {
  if (!record) {
    return (
      <section
        className="panel inspector-panel"
        aria-label="Medicine inspector"
      >
        <div className="inspector-placeholder">
          <EmptyState
            icon={Pill}
            title="Nothing selected"
            description="Pick a medicine from the results to inspect its catalog record, similar medicines, alternatives, and product image."
          />
        </div>
      </section>
    );
  }

  const subtitle =
    [record.generic, record.manufacturer].filter(Boolean).join(" · ") ||
    record.category ||
    "No additional catalog metadata";

  return (
    <section className="panel inspector-panel" aria-label="Medicine inspector">
      <header className="inspector-header">
        <p className="inspector-eyebrow">Selected record</p>
        <div className="inspector-heading-row">
          <h2 className="inspector-name">{record.name}</h2>
          {record.price ? (
            <span className="price-pill inspector-price">{record.price}</span>
          ) : null}
          <StarButton
            isFavorite={isFavorite}
            onToggle={onToggleFavorite}
            name={record.name}
          />
          <TrayButton
            isInTray={isInTray}
            isFull={trayIsFull}
            onToggle={onToggleTray}
            name={record.name}
          />
        </div>
        <p className="inspector-sub" title={subtitle}>
          {subtitle}
        </p>
      </header>

      <Tabs
        className="inspector-tabs"
        value={activeTab}
        onValueChange={(value) => {
          if (value && isInspectorTab(value)) onTabChange(value);
        }}
      >
        <TabsList className="inspector-tablist" aria-label="Inspector views">
          {INSPECTOR_TABS.map(({ value, label, icon: Icon }) => (
            <TabsTab key={value} className="inspector-tab" value={value}>
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
            </TabsTab>
          ))}
          <TabsIndicator className="inspector-tab-indicator" />
        </TabsList>

        <TabsPanel
          value="overview"
          className="inspector-panel-body"
          keepMounted
        >
          <OverviewTab
            record={record}
            active={activeTab === "overview"}
            retryBackoffMs={retryBackoffMs}
          />
        </TabsPanel>
        <TabsPanel
          value="similars"
          className="inspector-panel-body"
          keepMounted
        >
          <RelatedTab
            kind="similars"
            gname={record.gname}
            active={activeTab === "similars"}
            retryBackoffMs={retryBackoffMs}
          />
        </TabsPanel>
        <TabsPanel
          value="alternatives"
          className="inspector-panel-body"
          keepMounted
        >
          <RelatedTab
            kind="alternatives"
            gname={record.gname}
            active={activeTab === "alternatives"}
            retryBackoffMs={retryBackoffMs}
          />
        </TabsPanel>
        <TabsPanel value="image" className="inspector-panel-body" keepMounted>
          <ImageTab
            record={record}
            active={activeTab === "image"}
            retryBackoffMs={retryBackoffMs}
          />
        </TabsPanel>
      </Tabs>
    </section>
  );
}
