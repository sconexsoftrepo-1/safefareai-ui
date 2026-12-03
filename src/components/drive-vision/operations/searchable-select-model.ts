/** Option filtering for SearchableSelect. Pure: unit-tested. */

export interface PickOption {
  value: string;
  label: string;
  /** Secondary identifier, also searched (e.g. "ID 12 · +91 …", "Terminal 7108…"). */
  hint?: string;
}

/** Options whose label or hint contains every word of the query (case-insensitive). Pure: unit-tested. */
export function filterOptions<T extends PickOption>(options: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...options];
  return options.filter((o) => {
    const hay = `${o.label} ${o.hint ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
