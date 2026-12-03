import type { DateRange, DateRangeKey } from "../types";

/** IST has no DST, so a fixed offset is exact for day bucketing. */
const IST_OFFSET_MS = 5.5 * 3_600_000;
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export function startOfFleetDay(date: Date) {
  const shifted = date.getTime() + IST_OFFSET_MS;
  return new Date(Math.floor(shifted / DAY) * DAY - IST_OFFSET_MS);
}

export function addMs(date: Date, ms: number) {
  return new Date(date.getTime() + ms);
}

export function resolveDateRange(key: DateRangeKey, now: Date): DateRange {
  const today = startOfFleetDay(now);
  switch (key) {
    case "today":
      return { key, from: today, to: now, label: "Today" };
    case "7d":
      return { key, from: addMs(today, -6 * DAY), to: now, label: "Last 7 days" };
    case "30d":
      return { key, from: addMs(today, -29 * DAY), to: now, label: "Last 30 days" };
  }
}

export const DATE_RANGE_OPTIONS: { value: DateRangeKey; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

export function inRange(iso: string, from: Date, to: Date) {
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t <= to.getTime();
}

/** Time-of-day greeting in fleet time (IST). */
export function greeting(now: Date) {
  const hour = Math.floor(((now.getTime() + IST_OFFSET_MS) % DAY) / HOUR);
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

// ── Fleet calendar days as API ranges ────────────────────────────────────────
// The backend's ranges are [from, to) and its plain dates / "today" defaults are UTC dates. To filter by an IST
// calendar day the request must carry explicit IST boundaries, so these helpers send "YYYY-MM-DDT00:00:00+05:30".
// Responses are parsed with the standard ISO-8601 parser (`new Date(iso)` honours the offset); nothing here adds
// or subtracts 5 h 30 m from a response timestamp.

export const FLEET_OFFSET = "+05:30";
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" (an IST calendar day) → "YYYY-MM-DDT00:00:00+05:30", or null when not a real date. */
export function fleetDayStart(date: string): string | null {
  const m = ISO_DATE.exec(date.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}T00:00:00${FLEET_OFFSET}`;
}

/** The IST calendar day after "YYYY-MM-DD", as "YYYY-MM-DD" (null when invalid). */
export function nextFleetDay(date: string): string | null {
  if (!fleetDayStart(date)) return null;
  const [y, mo, d] = date.trim().split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * Inclusive IST calendar days `fromDate`…`toDate` as the API's half-open range: from = start of `fromDate`,
 * to = start of the day after `toDate`. Either side may be blank (left out). Null when a given date is invalid or the
 * range is reversed.
 */
export function fleetDayRange(fromDate: string, toDate: string): { from?: string; to?: string } | null {
  const out: { from?: string; to?: string } = {};
  if (fromDate.trim()) {
    const f = fleetDayStart(fromDate);
    if (!f) return null;
    out.from = f;
  }
  if (toDate.trim()) {
    const next = nextFleetDay(toDate);
    if (!next) return null;
    out.to = fleetDayStart(next)!;
  }
  if (fromDate.trim() && toDate.trim() && toDate.trim() < fromDate.trim()) return null;
  return out;
}

/** Today's IST calendar day as "YYYY-MM-DD". */
export function fleetToday(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Parses an ISO-8601 instant (any offset) to epoch ms; null when missing or invalid. Never shifts the offset. */
export function isoInstant(v: string | null | undefined): number | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}
