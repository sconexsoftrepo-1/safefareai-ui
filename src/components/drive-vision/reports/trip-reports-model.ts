import type { TripListQuery, TripReportDto, TripRow, TripTotals } from "@/features/drive-vision/api/types-trip-report";
import { isApiError } from "@/features/drive-vision/api/errors";
import { DAY, startOfFleetDay } from "@/features/drive-vision/utils/time";
import { tripIstInstant, tripWallClock } from "@/features/drive-vision/utils/trip-ist-time";
import { dateToIstInput, istInputToDate } from "../trips/track-model";
import { severityLabel } from "../alerts/alerts-model";
import { SEVERITY_LABEL, parseSeverityName } from "@/features/drive-vision/utils/severity";

/**
 * Trip Reports (GET /reports/trips, /reports/trips/{tripId}): filter → query, and the formatting rules shared by the
 * screen and the PDF. Pure: unit-tested.
 *
 * Missing vs zero: every formatter returns "—" (DASH) for an absent, null or non-finite value, and formats a real 0
 * as 0. Nothing is computed that the API didn't send.
 *
 * Times: every date-time this API returns carries IST wall-clock digits (despite the trailing "Z") and is displayed
 * exactly as received by formatTripReportTimestamp — no time-zone conversion anywhere in the display. Range inputs
 * (request parameters) keep their existing IST datetime-local → UTC conversion, which is unchanged.
 */

export const DASH = "—";
export const NOT_REPORTED = "Not reported";
export const TRIP_PAGE_SIZES = [10, 20, 50, 100] as const;
export const DEFAULT_TRIP_PAGE_SIZE = 20;

// ── Filters ──────────────────────────────────────────────────────────────────

export interface TripFilterForm {
  /** IST datetime-local ("YYYY-MM-DDTHH:mm"); blank = not sent. */
  from: string;
  /** IST datetime-local; blank = now (the API's default). */
  to: string;
  /** "all" or a vehicle id. */
  vehicleId: string;
  /** "all" or a driver id. */
  driverId: string;
  minDistanceKm: string;
  maxDistanceKm: string;
  hasAlerts: "any" | "yes" | "no";
  /** "any" or "1".."4". */
  maxSeverity: string;
  keyword: string;
}

/** Last 7 days in fleet time, open-ended (to = now), like the other reports. */
export function defaultTripFilters(now: Date): TripFilterForm {
  return {
    from: dateToIstInput(new Date(startOfFleetDay(now).getTime() - 6 * DAY)),
    to: "",
    vehicleId: "all",
    driverId: "all",
    minDistanceKm: "",
    maxDistanceKm: "",
    hasAlerts: "any",
    maxSeverity: "any",
    keyword: "",
  };
}

export const SEVERITY_OPTIONS = [{ value: "any", label: "Any severity" }, ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} · ${severityLabel(n)}` }))];
export const HAS_ALERTS_OPTIONS = [
  { value: "any", label: "Alerts: any" },
  { value: "yes", label: "With alerts" },
  { value: "no", label: "Without alerts" },
] as const;

const parseDistance = (v: string): number | null | "invalid" => {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : "invalid";
};

export type TripFilterErrors = Partial<Record<"from" | "to" | "minDistanceKm" | "maxDistanceKm", string>>;

/** Client checks that mirror the spec, so an invalid request is never sent. */
export function validateTripFilters(form: TripFilterForm, now: Date): TripFilterErrors {
  const errors: TripFilterErrors = {};
  const from = form.from ? istInputToDate(form.from) : null;
  const to = form.to ? istInputToDate(form.to) : null;
  if (form.from && !from) errors.from = "Enter a valid start date and time.";
  if (form.to && !to) errors.to = "Enter a valid end date and time.";
  if (from && from.getTime() > now.getTime()) errors.from = "The start is in the future.";
  if (from && to && from.getTime() >= to.getTime()) errors.to = "The end must be after the start.";
  const min = parseDistance(form.minDistanceKm);
  const max = parseDistance(form.maxDistanceKm);
  if (min === "invalid") errors.minDistanceKm = "Enter 0 or more.";
  if (max === "invalid") errors.maxDistanceKm = "Enter 0 or more.";
  if (typeof min === "number" && typeof max === "number" && min > max) errors.maxDistanceKm = "Must be at least the minimum.";
  return errors;
}

const positiveId = (v: string) => (/^\d{1,15}$/.test(v) && Number(v) > 0 ? Number(v) : undefined);

/**
 * GET /reports/trips query for a validated form. Blank fields are omitted (the server applies its defaults); `from`
 * and `to` are UTC ISO instants via toISOString(). `status` and `sort` are never sent: the spec documents no values.
 */
export function tripListQuery(form: TripFilterForm, pageNumber: number, pageSize: number): TripListQuery {
  const q: TripListQuery = { pageNumber, pageSize };
  const from = form.from ? istInputToDate(form.from) : null;
  const to = form.to ? istInputToDate(form.to) : null;
  if (from) q.from = from.toISOString();
  if (to) q.to = to.toISOString();
  const vehicleId = positiveId(form.vehicleId);
  if (vehicleId !== undefined) q.vehicleId = vehicleId;
  const driverId = positiveId(form.driverId);
  if (driverId !== undefined) q.driverId = driverId;
  const min = parseDistance(form.minDistanceKm);
  const max = parseDistance(form.maxDistanceKm);
  if (typeof min === "number") q.minDistanceKm = min;
  if (typeof max === "number") q.maxDistanceKm = max;
  if (form.hasAlerts !== "any") q.hasAlerts = form.hasAlerts === "yes";
  const sev = positiveId(form.maxSeverity);
  if (sev !== undefined && sev <= 4) q.maxSeverity = sev;
  const keyword = form.keyword.trim();
  if (keyword) q.keyword = keyword;
  return q;
}

/** How many filters differ from "no filter" (the date range doesn't count). */
export function activeFilterCount(form: TripFilterForm): number {
  return [form.vehicleId !== "all", form.driverId !== "all", !!form.minDistanceKm.trim(), !!form.maxDistanceKm.trim(), form.hasAlerts !== "any", form.maxSeverity !== "any", !!form.keyword.trim()].filter(Boolean).length;
}

// ── Formatting (missing ≠ zero) ──────────────────────────────────────────────

export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const has = (v: unknown): boolean => v !== null && v !== undefined && !(typeof v === "string" && v.trim() === "");

/** Thousands grouping (123,456.7), not lakh grouping (1,23,456.7), so values read the same for every reader. Units are the API's. */
const fixed = (v: number, digits: number) => v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const fmtCount = (v: unknown) => (isNum(v) ? Math.round(v).toLocaleString("en-US") : DASH);
export const fmtNumber = (v: unknown, digits = 1) => (isNum(v) ? fixed(v, digits) : DASH);
export const fmtKm = (v: unknown, digits = 1) => (isNum(v) ? `${fixed(v, digits)} km` : DASH);
export const fmtSpeed = (v: unknown) => (isNum(v) ? `${fixed(v, 1)} km/h` : DASH);
export const fmtPercent = (v: unknown) => (isNum(v) ? `${fixed(v, 1)}%` : DASH);
export const fmtLitres = (v: unknown) => (isNum(v) ? `${fixed(v, 2)} L` : DASH);
export const fmtText = (v: unknown) => (has(v) ? String(v).trim() : DASH);
export const fmtId = (v: unknown) => (isNum(v) ? String(Math.round(v)) : DASH);
export const fmtBool = (v: unknown, yes = "Yes", no = "No") => (v === true ? yes : v === false ? no : DASH);
/**
 * "1 · Critical": the numeric severity stays first (the report's Severity column remains numeric); the label is the
 * backend severityName when sent, else the shared numeric mapping. No number → "—" (a name alone never invents one).
 */
export const fmtSeverity = (v: unknown, name?: unknown) => {
  if (!isNum(v)) return DASH;
  const named = parseSeverityName(name);
  return `${Math.round(v)} · ${named ? SEVERITY_LABEL[named] : severityLabel(Math.round(v))}`;
};

/** Seconds → "2 h 05 m 09 s" / "5 m 09 s" / "42 s". Negative → "—". */
export function fmtDuration(v: unknown): string {
  if (!isNum(v) || v < 0) return DASH;
  const s = Math.round(v);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h} h ${p(m)} m ${p(sec)} s`;
  if (m > 0) return `${m} m ${p(sec)} s`;
  return `${sec} s`;
}

// ── Timestamps (original IST digits, no conversion) ─────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * THE timestamp formatter for every date-time in Trip Reports (grid, View Report, Evidence Index, PDF). The Trip
 * Reports API sends IST wall-clock digits with a misleading "Z" ("2026-11-16T16:19:28Z" means 4:19 PM IST), so the
 * year, month, day, hour and minute are read straight from the string (utils/trip-ist-time.ts) and shown as received:
 * no Date parsing, no browser time zone, no ±5:30, no date rollover → "16 Nov 2026, 4:19 PM" in every time zone.
 * Fractional seconds are accepted. Missing, null or invalid → "—". The API value is never modified.
 */
export function formatTripReportTimestamp(value: unknown): string {
  const w = typeof value === "string" ? tripWallClock(value) : null;
  if (!w) return DASH;
  const h12 = w.hour % 12 === 0 ? 12 : w.hour % 12;
  return `${w.day} ${MONTHS[w.month - 1]} ${w.year}, ${h12}:${String(w.minute).padStart(2, "0")} ${w.hour < 12 ? "AM" : "PM"}`;
}

/** "16 Nov 2026, 4:19 PM – 16 Nov 2026, 4:26 PM"; an unfinished trip ends "in progress". */
export function formatTripReportRange(start: unknown, end: unknown, inProgress?: unknown): string {
  const to = inProgress === true && !end ? "in progress" : formatTripReportTimestamp(end);
  return `${formatTripReportTimestamp(start)} – ${to}`;
}

/**
 * Sort key for a report timestamp, from the same digits the formatter shows (all report times share the IST
 * convention, so they order consistently); +∞ when missing or invalid. Ordering only — never displayed.
 */
export const tripReportMs = (value: unknown): number => (typeof value === "string" ? (tripIstInstant(value) ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY);

/** A date-only value ("2026-11-10") shown as its own calendar day; a full timestamp uses formatTripReportTimestamp. */
export const fmtDay = (v: unknown) => {
  if (typeof v !== "string" || !v.trim()) return DASH;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return formatTripReportTimestamp(v);
  const w = tripWallClock(`${v.trim()}T00:00:00`);
  return w ? `${w.day} ${MONTHS[w.month - 1]} ${w.year}` : DASH;
};

export const fmtLatLon = (lat: unknown, lon: unknown) => (isNum(lat) && isNum(lon) ? `${lat.toFixed(5)}, ${lon.toFixed(5)}` : DASH);

/** "In progress" / "Completed" from the documented `inProgress` flag; "—" when the server didn't say. */
export const tripStatusLabel = (inProgress: unknown) => (inProgress === true ? "In progress" : inProgress === false ? "Completed" : DASH);

export const vehicleLabel = (r: Pick<TripRow, "vehicleNumber" | "deviceName" | "deviceId">) =>
  has(r.vehicleNumber) ? String(r.vehicleNumber).trim() : has(r.deviceName) ? String(r.deviceName).trim() : isNum(r.deviceId) ? `Device ${r.deviceId}` : DASH;

// ── Summary cards (data.totals) ──────────────────────────────────────────────

export interface SummaryCard {
  id: string;
  label: string;
  value: string;
}

/** Cards for the totals the API returned; a metric it didn't return is left out (no placeholder zero). */
export function summaryCards(t: TripTotals | null | undefined): SummaryCard[] {
  if (!t) return [];
  const defs: [keyof TripTotals, string, (v: unknown) => string][] = [
    ["tripCount", "Total trips", fmtCount],
    ["completedTrips", "Completed", fmtCount],
    ["inProgressTrips", "In progress", fmtCount],
    ["totalDistanceKm", "Total distance", (v) => fmtKm(v)],
    ["drivingSeconds", "Driving time", fmtDuration],
    ["alertCount", "Total alerts", fmtCount],
  ];
  return defs.filter(([k]) => isNum(t[k])).map(([k, label, f]) => ({ id: k, label, value: f(t[k]) }));
}

// ── File name ────────────────────────────────────────────────────────────────

const fileSafe = (v: string) => v.normalize("NFKD").replace(/[^A-Za-z0-9-]+/g, "").slice(0, 40);

/** IST calendar day (YYYYMMDD) of an instant (used only for "now" when the API sent no generatedAt). */
function istDayStamp(d: Date) {
  return new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * "SafeFare_Trip_Report_<tripId>_<vehicle>_<YYYYMMDD>.pdf" from the response: trip id, vehicle number (or device name),
 * and the report's generatedAt date as received (today in IST if the server didn't send it). Only [A-Za-z0-9-] survive.
 */
export function tripReportFileName(report: TripReportDto, fallbackTripId: number, now: Date = new Date()): string {
  const id = isNum(report.trip?.tripId) ? Math.round(report.trip!.tripId!) : fallbackTripId;
  const vehicle = fileSafe(String(report.vehicle?.vehicleNumber ?? report.vehicle?.deviceName ?? ""));
  // generatedAt's own date digits (no conversion); today in IST when the server didn't send it.
  const g = typeof report.generatedAt === "string" ? tripWallClock(report.generatedAt) : null;
  const day = g ? `${g.year}${String(g.month).padStart(2, "0")}${String(g.day).padStart(2, "0")}` : istDayStamp(now);
  return ["SafeFare_Trip_Report", String(id), vehicle, day].filter(Boolean).join("_") + ".pdf";
}

// ── Errors ───────────────────────────────────────────────────────────────────

/** Fallback wording per documented status, used when the server sent no message. */
const STATUS_TEXT: Record<number, string> = {
  400: "The server rejected the request parameters.",
  401: "Your session is not valid. Please sign in again.",
  403: "You don't have permission to view trip reports (report.read).",
  404: "This trip wasn't found in your tenant.",
  500: "The server ran into a problem. Quote the reference below if it persists.",
  502: "The GPS vendor rejected the server's credentials or sent an invalid response.",
  503: "The report service or its data is unavailable right now.",
  504: "The GPS vendor didn't confirm the outcome. Check again before retrying.",
};

/** Title + message + reference for a failed trip-report request. Never includes a stack trace. */
export function describeTripReportError(err: unknown): { title: string; message: string; meta: string | null; retry: boolean } {
  if (err instanceof RangeError) return { title: "Invalid request", message: err.message, meta: null, retry: false };
  if (!isApiError(err)) return { title: "Something went wrong", message: "Please try again.", meta: null, retry: true };
  if (err.kind === "network") return { title: "Can't reach the server", message: "Check your connection and try again.", meta: null, retry: true };
  if (err.kind === "timeout") return { title: "The server took too long", message: "Please try again.", meta: null, retry: true };
  const status = err.status ?? 0;
  const fields = (err.fieldErrors ?? []).map((f) => [f.field, f.message].filter(Boolean).join(": ")).filter(Boolean);
  const message = [err.message || STATUS_TEXT[status] || `Request failed (HTTP ${status}).`, ...fields].join(" ");
  const meta = [status ? `HTTP ${status}` : null, err.errorCode, err.requestId ? `ref ${err.requestId}` : null].filter(Boolean).join(" · ") || null;
  const title = status === 403 ? "No access to trip reports" : status === 404 ? "Trip not found" : status === 400 ? "Invalid request" : status >= 500 ? "Report unavailable" : "Couldn't load the report";
  return { title, message, meta, retry: status !== 400 && status !== 401 && status !== 403 && status !== 404 };
}
