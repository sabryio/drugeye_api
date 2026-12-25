import type { SearchButton } from "../rpc/contract";

export interface SearchMode {
  value: SearchButton;
  label: string;
  shortLabel: string;
  postedField: string;
  description: string;
}

export const SEARCH_MODES: readonly SearchMode[] = [
  {
    value: "search",
    label: "Search",
    shortLabel: "Search",
    postedField: "b1=search",
    description:
      "Default product search. Best for brand names — observed 10 results for “paracetamol”.",
  },
  {
    value: "ex",
    label: "Ex — exact",
    shortLabel: "Ex",
    postedField: "BtnSearchEx=Ex",
    description:
      "Alternate submit button. Returned no results for “paracetamol” in live checks.",
  },
  {
    value: "g",
    label: "G — generic name",
    shortLabel: "G",
    postedField: "BG=G",
    description:
      "Generic-name lookup. Returns up to 100 records — the widest result set observed.",
  },
  {
    value: "p",
    label: "P",
    shortLabel: "P",
    postedField: "BP=P",
    description:
      "Undocumented submit button. Returned no results for “paracetamol” in live checks.",
  },
  {
    value: "ph",
    label: "PH",
    shortLabel: "PH",
    postedField: "Button1=PH",
    description:
      "Undocumented submit button. Returned one unrelated result for “paracetamol”.",
  },
  {
    value: "help",
    label: "Help",
    shortLabel: "Help",
    postedField: "BtnHelp=H",
    description: "Opens the site's help page, which contains no results table.",
  },
];

export const SEARCH_MODE_BY_VALUE: Record<SearchButton, SearchMode> =
  Object.fromEntries(SEARCH_MODES.map((mode) => [mode.value, mode])) as Record<
    SearchButton,
    SearchMode
  >;

const SEARCH_BUTTON_VALUES = new Set<string>(
  SEARCH_MODES.map((mode) => mode.value),
);

export function isSearchButton(value: string): value is SearchButton {
  return SEARCH_BUTTON_VALUES.has(value);
}

export const EXAMPLE_TERMS = [
  "paracetamol",
  "ibuprofen",
  "amoxicillin",
  "vitamin c",
] as const;

export const FAVORITES_STORE_KEY = "superdrugeye.favorites";

export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const CACHE_MAX_SEARCH = 50;
export const CACHE_MAX_DETAILS = 200;
export const CACHE_MAX_GNAME = 200;
