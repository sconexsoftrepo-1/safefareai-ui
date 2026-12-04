/**
 * The one alarm-severity model (backend change of 03 Dec 2026). Pure: unit-tested.
 *
 *   1 = CRITICAL · 2 = MODERATE · 3 = GENERAL · 4 = NOTICE
 *
 * `severityName` from the backend is the display value. While a backend without the field is still running, the
 * numeric `severity` is mapped instead (compatibility fallback). A null severity is "unclassified": it is never turned
 * into CRITICAL or any other level, and nothing here derives a new severity from other data. The numeric value stays
 * what filters and API requests use.
 */

export const SEVERITY_NAMES = ["CRITICAL", "MODERATE", "GENERAL", "NOTICE"] as const;
export type SeverityName = (typeof SEVERITY_NAMES)[number];
export type SeverityNumber = 1 | 2 | 3 | 4;

export const SEVERITY_NUMBER: Record<SeverityName, SeverityNumber> = { CRITICAL: 1, MODERATE: 2, GENERAL: 3, NOTICE: 4 };
export const SEVERITY_LABEL: Record<SeverityName, string> = { CRITICAL: "Critical", MODERATE: "Moderate", GENERAL: "General", NOTICE: "Notice" };
/** StatusBadge tones: red, orange, blue, grey. */
export const SEVERITY_TONE: Record<SeverityName, "danger" | "serious" | "info" | "neutral"> = { CRITICAL: "danger", MODERATE: "serious", GENERAL: "info", NOTICE: "neutral" };

/** The documented numeric values, in order (filters, alarm-type queries). */
export const SEVERITY_VALUES: readonly SeverityNumber[] = [1, 2, 3, 4];

/** A backend `severityName`, or null for anything else (null, missing, unknown text). */
export function parseSeverityName(v: unknown): SeverityName | null {
  return typeof v === "string" && (SEVERITY_NAMES as readonly string[]).includes(v) ? (v as SeverityName) : null;
}

/** 1–4 → name; anything else (null, 0, 5, 2.5, "1") → null. */
export function severityNameFromNumber(v: unknown): SeverityName | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 4 ? SEVERITY_NAMES[v - 1] : null;
}

export interface ResolvedSeverity {
  name: SeverityName;
  label: string;
  tone: (typeof SEVERITY_TONE)[SeverityName];
  /** "name" = the backend's severityName; "number" = rollout fallback from the numeric severity. */
  source: "name" | "number";
}

/**
 * What to show for a record. A valid `severityName` wins. An explicit `severityName: null` from the new backend means
 * unclassified (no fallback). Only when the field is absent, or holds an unknown value, is the numeric severity mapped.
 */
export function resolveSeverity(src: { severityName?: unknown; severity?: unknown } | null | undefined): ResolvedSeverity | null {
  if (!src) return null;
  const named = parseSeverityName(src.severityName);
  if (named) return { name: named, label: SEVERITY_LABEL[named], tone: SEVERITY_TONE[named], source: "name" };
  if (src.severityName === null) return null;
  const fromNumber = severityNameFromNumber(src.severity);
  return fromNumber ? { name: fromNumber, label: SEVERITY_LABEL[fromNumber], tone: SEVERITY_TONE[fromNumber], source: "number" } : null;
}

/** "Critical" for 1 … "Notice" for 4; other numbers stay visible as "Level n". */
export function severityLabel(severity: number): string {
  const name = severityNameFromNumber(severity);
  return name ? SEVERITY_LABEL[name] : `Level ${severity}`;
}

/** Numeric filter values to send: valid 1–4 only, de-duplicated, ascending. Never a name. */
export function severityFilterValues(values: readonly unknown[] | null | undefined): SeverityNumber[] {
  const out = new Set<SeverityNumber>();
  for (const v of values ?? []) {
    const n = typeof v === "string" && /^\d$/.test(v.trim()) ? Number(v) : v;
    if (severityNameFromNumber(n)) out.add(n as SeverityNumber);
  }
  return [...out].sort((a, b) => a - b);
}

export type SeverityCounts = Record<SeverityName, number>;

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/**
 * A backend `unreadBySeverity` object, or null when the backend didn't send one (older build): callers then show no
 * breakdown instead of a made-up one. A missing or invalid key inside a sent object reads as 0.
 */
export function readSeverityCounts(v: unknown): SeverityCounts | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return { CRITICAL: count(o.CRITICAL), MODERATE: count(o.MODERATE), GENERAL: count(o.GENERAL), NOTICE: count(o.NOTICE) };
}

/**
 * True only when a later successful poll reports more critical unread notifications than the previous successful one.
 * The first poll (prev null) and unknown counts never trigger, so the same count never re-notifies.
 */
export function criticalIncreased(prev: number | null, next: number | null): boolean {
  return prev !== null && next !== null && next > prev;
}
