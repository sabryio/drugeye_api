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
