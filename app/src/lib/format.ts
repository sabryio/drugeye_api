import type { DrugRecord } from "../rpc/contract";

/** Stable key for a record independent of the list it came from. */
export function recordKey(record: DrugRecord): string {
  return [
    record.name,
    record.price ?? "",
    record.gname ?? "",
    record.more_title ?? "",
    record.manufacturer ?? "",
  ].join("\u001f");
}

export function recordMatches(a: DrugRecord, b: DrugRecord): boolean {
  return recordKey(a) === recordKey(b);
}

/** Key sent to the details endpoint (`more_title` when present, else name). */
export function detailsLookupName(record: DrugRecord): string {
  return record.more_title ?? record.name;
}

export function hostOf(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatRelativeTime(timestamp: number): string {
  const delta = Date.now() - timestamp;
  const minutes = Math.round(delta / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

/**
 * Split a SuperDrugEye description string into clean paragraphs.
 *
 * The live site encodes section breaks as "$" within a single text blob and
 * uses "^" as a sub-delimiter for numbered list items (e.g. "1^To relieve…").
 * This function splits on "$", normalises "^" to a space, collapses whitespace,
 * and returns only non-empty paragraphs, ready to render.
 */
export function formatDescription(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split("$")
    .map((segment) => segment.replace(/\^/g, " ").replace(/\s+/g, " ").trim())
    .filter((segment) => segment.length > 0);
}

export type DescriptionBlock =
  | { kind: "heading"; text: string }
  | { kind: "prose"; text: string }
  | { kind: "list"; items: Array<{ n: number; text: string }> }
  | { kind: "deflist"; items: Array<{ term: string; detail: string }> };

export interface DescriptionSection {
  heading: string | null;
  blocks: DescriptionBlock[];
}

/**
 * Parse a SuperDrugEye description string into structured sections.
 *
 * Detects section headings (short lines without trailing punctuation that are
 * not numbered list items), numbered list items (lines starting with a digit
 * and a period or parenthesis), and prose paragraphs.
 */
export function parseDescription(
  raw: string | undefined | null,
): DescriptionSection[] {
  if (!raw) return [];

  const normalised = raw.replace(/\$/g, "\n").replace(/\^/g, " ");

  const lines = normalised
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const isHeading = (line: string): boolean =>
    line.length < 72 && !/[.!?:,]$/.test(line) && !/^\d+[.)]/.test(line);

  const isListItem = (line: string): boolean => /^\d+[.)]/.test(line);

  const isDefItem = (line: string): boolean => {
    const colon = line.indexOf(": ");
    return colon > 0 && colon < 48 && !/^\d+[.)]/.test(line);
  };

  const sections: DescriptionSection[] = [];
  let current: DescriptionSection = { heading: null, blocks: [] };
  let pendingListItems: Array<{ n: number; text: string }> = [];
  let pendingDefItems: Array<{ term: string; detail: string }> = [];

  const flushList = () => {
    if (pendingListItems.length > 0) {
      current.blocks.push({ kind: "list", items: [...pendingListItems] });
      pendingListItems = [];
    }
  };

  const flushDef = () => {
    if (pendingDefItems.length > 0) {
      current.blocks.push({ kind: "deflist", items: [...pendingDefItems] });
      pendingDefItems = [];
    }
  };

  for (const line of lines) {
    if (isHeading(line)) {
      flushList();
      flushDef();
      if (current.heading !== null || current.blocks.length > 0) {
        sections.push(current);
        current = { heading: null, blocks: [] };
      }
      current.heading = line;
    } else if (isListItem(line)) {
      flushDef();
      const match = /^(\d+)[.)]\s*(.+)$/.exec(line);
      const n = match ? parseInt(match[1], 10) : pendingListItems.length + 1;
      const text = match
        ? match[2].trim()
        : line.replace(/^\d+[.)]/, "").trim();
      pendingListItems.push({ n, text });
    } else if (isDefItem(line)) {
      flushList();
      const colon = line.indexOf(": ");
      pendingDefItems.push({
        term: line.slice(0, colon).trim(),
        detail: line.slice(colon + 2).trim(),
      });
    } else {
      flushList();
      flushDef();
      const last = current.blocks.at(-1);
      if (last?.kind === "prose") {
        last.text = `${last.text}\n${line}`;
      } else {
        current.blocks.push({ kind: "prose", text: line });
      }
    }
  }

  flushList();
  flushDef();
  if (current.heading !== null || current.blocks.length > 0) {
    sections.push(current);
  }

  return sections;
}
