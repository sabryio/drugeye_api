export const INSPECTOR_TAB_VALUES = [
  "overview",
  "similars",
  "alternatives",
  "image",
] as const;

/** Inspector tabs available for a selected search result. */
export type InspectorTab = (typeof INSPECTOR_TAB_VALUES)[number];

export function isInspectorTab(value: string): value is InspectorTab {
  return (INSPECTOR_TAB_VALUES as readonly string[]).includes(value);
}

/** Lifecycle of the current catalog search request. */
export type SearchPhase = "idle" | "loading" | "success" | "error";
