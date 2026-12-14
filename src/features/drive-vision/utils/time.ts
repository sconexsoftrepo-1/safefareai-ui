import type { DateRange, DateRangeKey } from "../types";
import { formatDate } from "./format";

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

/** "YYYY-MM-DD" shifted by `days` calendar days (null when invalid). */
export function addFleetDays(date: string, days: number): string | null {
  if (!fleetDayStart(date)) return null;
  const [y, mo, d] = date.trim().split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

// ── Day ranges (shared DateRangePicker) ──────────────────────────────────────
// A screen's selected range is either a quick-pick preset, re-resolved against `now` on every use (so "Today" moves on
// at midnight), or two inclusive IST calendar days the user chose. Requests get the API's half-open [from, to):
// from = start of the From day, to = start of the day after the To day, both with the +05:30 offset.

/** Quick picks. `next14` (today and the 13 days after it) is for forward-looking screens such as Dispatch. */
export type DayRangePreset = DateRangeKey | "next14";

export type DayRangeValue = { preset: DayRangePreset } | { preset: "custom"; fromDate: string; toDate: string };

/** Inclusive IST calendar days, "YYYY-MM-DD". */
export interface DayRangeDates {
  fromDate: string;
  toDate: string;
}

export const DAY_RANGE_PRESET_LABEL: Record<DayRangePreset, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  next14: "Next 14 days",
};

/** The quick picks every history screen offers. */
export const DEFAULT_DAY_RANGE_PRESETS: readonly DayRangePreset[] = ["today", "7d", "30d"];

const PRESET_SPAN: Record<DayRangePreset, [number, number]> = { today: [0, 0], "7d": [-6, 0], "30d": [-29, 0], next14: [0, 13] };

export function isDayRangePreset(v: unknown): v is DayRangePreset {
  return typeof v === "string" && Object.hasOwn(PRESET_SPAN, v);
}

/** The calendar days a preset covers on `now`'s IST day. */
export function presetDayRange(preset: DayRangePreset, now: Date): DayRangeDates {
  const today = fleetToday(now);
  const [a, b] = PRESET_SPAN[preset];
  return { fromDate: addFleetDays(today, a)!, toDate: addFleetDays(today, b)! };
}

/** The calendar days a value covers: a preset is resolved against `now`, custom days are returned as chosen. */
export function dayRangeDates(value: DayRangeValue, now: Date): DayRangeDates {
  return value.preset === "custom" ? { fromDate: value.fromDate, toDate: value.toDate } : presetDayRange(value.preset, now);
}

/** Why a From/To pair can't be used, or null when it can. Both days are required and From must not be after To. */
export function dayRangeError(fromDate: string, toDate: string): string | null {
  if (!fromDate.trim()) return "Choose a From date.";
  if (!toDate.trim()) return "Choose a To date.";
  if (!fleetDayStart(fromDate)) return "Enter a valid From date.";
  if (!fleetDayStart(toDate)) return "Enter a valid To date.";
  if (toDate.trim() < fromDate.trim()) return "The From date must be on or before the To date.";
  return null;
}

/**
 * The value as an API date-time range [from, to): e.g. 7–8 Dec → { from: "2026-12-07T00:00:00+05:30",
 * to: "2026-12-09T00:00:00+05:30" }. An unusable custom value (never produced by the picker) falls back to the last
 * 7 days rather than sending an open range.
 */
export function dayRangeQuery(value: DayRangeValue, now: Date, opts: { capAtNow?: boolean } = {}): { from: string; to: string } {
  const d = dayRangeDates(value, now);
  const r = dayRangeError(d.fromDate, d.toDate) ? null : fleetDayRange(d.fromDate, d.toDate);
  if (!r?.from || !r.to) return dayRangeQuery({ preset: "7d" }, now, opts);
  // Vendor-backed reads (GPSTrackTech) were always sent `to` = now: keep that for a range still running. [from, now)
  // holds every record [from, end of To day) can hold today.
  if (opts.capAtNow && Date.parse(r.to) > now.getTime() && Date.parse(r.from) < now.getTime()) return { from: r.from, to: now.toISOString() };
  return { from: r.from, to: r.to };
}

/** True when the range's To day is today or later in IST, i.e. records can still arrive inside it. */
export function dayRangeIsOpen(value: DayRangeValue, now: Date): boolean {
  return dayRangeDates(value, now).toDate >= fleetToday(now);
}

/**
 * The value as plain-date parameters, for endpoints whose `from`/`to` are `date` (GET /leave-requests). The API's
 * ranges are [from, to), so `to` is the day after the To day.
 */
export function dayRangePlainDates(value: DayRangeValue, now: Date): { from: string; to: string } {
  const q = dayRangeQuery(value, now);
  return { from: q.from.slice(0, 10), to: q.to.slice(0, 10) };
}

/** Number of calendar days in the range (inclusive). */
export function dayRangeLength(value: DayRangeValue, now: Date): number {
  const q = dayRangeQuery(value, now);
  return Math.round((Date.parse(q.to) - Date.parse(q.from)) / DAY);
}

const dayLabel = (date: string) => {
  const start = fleetDayStart(date);
  return start ? formatDate(start) : date;
};

/** "Last 7 days", or for custom days "01 Dec 2026" / "01 Dec 2026 – 08 Dec 2026". */
export function dayRangeLabel(value: DayRangeValue, now: Date): string {
  if (value.preset !== "custom") return DAY_RANGE_PRESET_LABEL[value.preset];
  const d = dayRangeDates(value, now);
  return d.fromDate === d.toDate ? dayLabel(d.fromDate) : `${dayLabel(d.fromDate)} – ${dayLabel(d.toDate)}`;
}

/** The label for use inside a sentence: "last 7 days", "today", "01 Dec 2026 – 08 Dec 2026". */
export function dayRangeText(value: DayRangeValue, now: Date): string {
  return value.preset === "custom" ? dayRangeLabel(value, now) : dayRangeLabel(value, now).toLowerCase();
}

/** Compact span for metric captions: "today", "7 d", "1 Dec 2026". */
export function dayRangeShort(value: DayRangeValue, now: Date): string {
  if (value.preset === "today") return "today";
  if (value.preset === "custom") return dayRangeLength(value, now) === 1 ? dayRangeLabel(value, now) : `${dayRangeLength(value, now)} d`;
  return `${dayRangeLength(value, now)} d`;
}

/**
 * The value as Date bounds for client-side bucketing (dashboard trends): from = start of the From day; to = now while
 * the range is still running, otherwise the last millisecond of the To day.
 */
export function dayRangeWindow(value: DayRangeValue, now: Date): DateRange {
  const q = dayRangeQuery(value, now);
  const from = new Date(q.from);
  const end = Date.parse(q.to);
  const to = now.getTime() >= from.getTime() && now.getTime() < end ? now : new Date(end - 1);
  const key: DateRange["key"] = value.preset === "custom" || value.preset === "next14" ? "custom" : value.preset;
  return { key, from, to, label: dayRangeLabel(value, now) };
}

/** Stable identity of the range a value covers on `now` (for query keys). */
export function dayRangeKey(value: DayRangeValue, now: Date): string {
  const q = dayRangeQuery(value, now);
  return `${q.from}~${q.to}`;
}

/**
 * Reads a value from URL params `range` (a preset or "custom") plus `from`/`to` ("YYYY-MM-DD", custom only). Anything
 * missing or invalid gives `fallback`.
 */
export function parseDayRangeParams(params: { get(name: string): string | null }, fallback: DayRangeValue): DayRangeValue {
  const range = params.get("range");
  if (isDayRangePreset(range)) return { preset: range };
  if (range === "custom") {
    const fromDate = params.get("from") ?? "";
    const toDate = params.get("to") ?? "";
    if (!dayRangeError(fromDate, toDate)) return { preset: "custom", fromDate, toDate };
  }
  return fallback;
}

/** Writes a value to URL params (the inverse of parseDayRangeParams); `fallback` is left out. */
export function setDayRangeParams(q: URLSearchParams, value: DayRangeValue, fallback: DayRangeValue) {
  if (value.preset !== "custom") {
    if (fallback.preset !== value.preset) q.set("range", value.preset);
    return;
  }
  q.set("range", "custom");
  q.set("from", value.fromDate);
  q.set("to", value.toDate);
}

/** Parses an ISO-8601 instant (any offset) to epoch ms; null when missing or invalid. Never shifts the offset. */
export function isoInstant(v: string | null | undefined): number | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}
