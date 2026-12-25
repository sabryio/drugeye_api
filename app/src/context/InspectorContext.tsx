import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { isInspectorTab, type InspectorTab } from "../lib/types";

interface InspectorContextValue {
  activeTab: InspectorTab;
  setActiveTab: (tab: InspectorTab) => void;
}

const InspectorContext = createContext<InspectorContextValue | null>(null);

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("overview");

  return (
    <InspectorContext.Provider value={{ activeTab, setActiveTab }}>
      {children}
    </InspectorContext.Provider>
  );
}

export function useInspectorTab(): InspectorContextValue {
  const ctx = useContext(InspectorContext);
  if (!ctx)
    throw new Error("useInspectorTab must be used inside InspectorProvider");
  return ctx;
}

export function useInspectorTabChange(): (value: string) => void {
  const { setActiveTab } = useInspectorTab();
  return (value: string) => {
    if (isInspectorTab(value)) setActiveTab(value);
  };
}
