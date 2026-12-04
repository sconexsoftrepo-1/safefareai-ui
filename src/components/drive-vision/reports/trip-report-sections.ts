import type { TripAlertItem, TripAlertSection, TripChecklist, TripEvidenceRow, TripPlace, TripReportAlertRow, TripReportDto } from "@/features/drive-vision/api/types-trip-report";
import { linkState } from "../alerts/evidence-model";
import {
  DASH,
  fmtBool,
  fmtCount,
  fmtDay,
  fmtDuration,
  fmtId,
  fmtKm,
  fmtLatLon,
  fmtLitres,
  fmtNumber,
  fmtPercent,
  fmtSeverity,
  fmtSpeed,
  fmtText,
  formatTripReportRange,
  formatTripReportTimestamp as ts,
  isNum,
  tripReportMs,
  tripStatusLabel,
} from "./trip-reports-model";
import { buildRouteMapPlan, isValidCoord, type RouteMapPlan } from "./trip-route-map";

/**
 * The trip report as a renderer-neutral document (header + sections A–J). The detail drawer renders it as HTML and
 * the PDF renderer draws it with jsPDF, so both show the same values. Pure: unit-tested.
 *
 * One place per value: Trip ID, vehicle, driver and the trip period are in the header only; status lives in the
 * overview cards; the speed limit only in Speed; the idle fuel rate only in Mileage; every alert / alarm / platform
 * alert / timeline entry appears once in the unified event list; the evidence index exists once.
 *
 * Visibility: optional sections (dispatch, geofences & passengers, speed, safety, mileage) are left out when the
 * response has nothing meaningful for them; compliance states are summarised in one compact table rather than a
 * page of "No data" cards.
 *
 * Values: missing → "—" / omitted, a real 0 → 0; nothing derived that the API didn't send (no fuel cost, score,
 * route or durations). Inconsistent values are shown as supplied and flagged for backend validation. Private fields
 * (SIM number, driver address / date of birth / emergency contact / IC card / licence number, vendor licence and
 * card, media file paths) are never included.
 */

export const REPORT_TITLE = "SAFEFARE AI — TRIP REPORT";

export type Cell = string | { text: string; url: string };

export interface Card {
  label: string;
  value: string;
  sub?: string;
}

export type Block =
  | { kind: "cards"; items: Card[] }
  | { kind: "fields"; rows: [string, string][] }
  | { kind: "table"; title?: string; columns: string[]; rows: Cell[][]; note?: string; widths?: Record<number, number> }
  | { kind: "note"; text: string; tone: "info" | "warning" }
  | { kind: "text"; label: string; text: string }
  | { kind: "map"; plan: RouteMapPlan | null; unavailable: string | null }
  | { kind: "bars"; title: string; items: { label: string; percent: number | null; value: string }[] }
  | { kind: "score"; score: string; grade: string; rating: string; items: Card[] };

export interface ReportSection {
  id: "overview" | "journey" | "vehicle-driver" | "dispatch" | "mileage" | "speed" | "safety" | "events" | "geofence-passengers" | "compliance" | "master-trip" | "times" | "driving-idle" | "gps-trips";
  letter: string;
  title: string;
  blocks: Block[];
}

export interface ReportHeader {
  title: string;
  generatedAt: string;
  tripId: string;
  vehicle: string;
  driver: string;
  period: string;
  /** Header labels; the single-trip report uses "Trip ID" / "Trip period". */
  labels?: { id: string; period: string; subject: string };
}

export interface ReportEvent {
  key: string;
  kind: "trip" | "alert" | "timeline";
  timeMs: number;
  time: string;
  title: string;
  severity: string;
  status: string;
  speed: string;
  location: string;
  lat: number | null;
  lon: number | null;
  evidence: string;
  sources: string;
  /** Marker label on the route map (S / E / 1–9 / A–Z), when plotted. */
  mapLabel: string;
}

export interface ReportDocument {
  header: ReportHeader;
  sections: ReportSection[];
  events: ReportEvent[];
  map: RouteMapPlan | null;
}

export interface SectionContext {
  hosts?: readonly string[];
  pageProtocol?: string;
}

const arr = <T>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);
const compact = (blocks: (Block | null | false | undefined)[]): Block[] => blocks.filter((b): b is Block => !!b);
/** Field list without rows the response didn't supply; null when nothing is left. */
const fields = (rows: [string, string][]): Block | null => {
  const kept = rows.filter(([, v]) => v !== DASH);
  return kept.length ? { kind: "fields", rows: kept } : null;
};
/** Cards for supplied values only (a real 0 is supplied). */
const cards = (items: Card[]): Block | null => {
  const kept = items.filter((c) => c.value !== DASH);
  return kept.length ? { kind: "cards", items: kept } : null;
};
const same = (a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" && a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
const humanize = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : DASH);
const place = (p: TripPlace | null | undefined) => {
  if (!p) return DASH;
  const label = fmtText(p.label);
  const coords = fmtLatLon(p.lat, p.lon);
  if (label !== DASH && coords !== DASH) return `${label} (${coords})`;
  return label !== DASH ? label : coords;
};
/** Ordering key from the same IST digits the formatter shows (never displayed). */
const timeMs = tripReportMs;

function linkCell(url: unknown, text: string, ctx: SectionContext): Cell {
  if (typeof url !== "string" || !url) return "No link";
  const { state } = linkState(url, { hosts: ctx.hosts, pageProtocol: ctx.pageProtocol ?? (typeof location === "undefined" ? undefined : location.protocol) });
  return state === "ready" ? { text, url } : "Link not approved";
}

// ── Header ───────────────────────────────────────────────────────────────────

function header(r: TripReportDto): ReportHeader {
  const v = r.vehicle;
  const number = fmtText(v?.vehicleNumber);
  const device = fmtText(v?.deviceName);
  const vehicle = number === DASH ? device : device === DASH || same(number, device) ? number : `${number} (${device})`;
  const t = r.trip;
  return {
    title: REPORT_TITLE,
    generatedAt: ts(r.generatedAt),
    tripId: fmtId(t?.tripId),
    vehicle,
    driver: fmtText(r.driver?.name ?? r.driver?.profile?.name),
    // Every report time is shown as its original IST digits (formatTripReportTimestamp), never shifted by ±5:30.
    period: formatTripReportRange(t?.startTime, t?.endTime, t?.inProgress),
  };
}

// ── Events (one list, de-duplicated) ─────────────────────────────────────────

const ALERT_SOURCES = [
  ["alerts", "Alerts"],
  ["alarms", "Alarms"],
  ["platformAlerts", "Platform alerts"],
] as const;

export interface MergedAlert {
  alert: TripReportAlertRow;
  evidence: TripEvidenceRow[];
  sources: string[];
}

/**
 * Identity used to merge the same event across alerts / alarms / platformAlerts: the alert `id` when present;
 * otherwise (documented fallback) alarm time + alarm name + coordinates. Rows with neither are kept separately.
 */
export function alertIdentity(a: TripReportAlertRow): string | null {
  if (isNum(a.id)) return `id:${a.id}`;
  if (a.alarmTime && a.alarmName) return `t:${a.alarmTime}|${a.alarmName.trim().toLowerCase()}|${a.lat ?? ""}|${a.lon ?? ""}`;
  return null;
}

export function mergeAlertItems(r: TripReportDto): MergedAlert[] {
  const byKey = new Map<string, MergedAlert>();
  const out: MergedAlert[] = [];
  for (const [key, label] of ALERT_SOURCES) {
    for (const item of arr((r[key] as TripAlertSection | null | undefined)?.items) as TripAlertItem[]) {
      const alert = item?.alert;
      if (!alert) continue;
      const id = alertIdentity(alert);
      const existing = id ? byKey.get(id) : undefined;
      if (existing) {
        if (!existing.sources.includes(label)) existing.sources.push(label);
        const seen = new Set(existing.evidence.map((e) => e.id).filter(isNum));
        for (const e of arr(item.evidence)) if (!isNum(e.id) || !seen.has(e.id)) existing.evidence.push(e);
        continue;
      }
      const merged: MergedAlert = { alert, evidence: [...arr(item.evidence)], sources: [label] };
      if (id) byKey.set(id, merged);
      out.push(merged);
    }
  }
  return out;
}

const INCIDENT_LABELS = [..."123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const TRIP_EDGE = /\b(start|started|begin|began|end|ended|finish|finished|complete|completed|stop(ped)?)\b/i;

/**
 * The unified chronological event list: trip start, every alert once (with the sections that list it), timeline
 * entries that aren't already an alert (same refId, or same time and title) or the trip start/end, and trip end.
 * Entries with real coordinates get map labels 1–9, A–Z in list order.
 */
export function buildEventList(r: TripReportDto): ReportEvent[] {
  const events: ReportEvent[] = [];
  const merged = mergeAlertItems(r);
  const alertIds = new Set(merged.map((m) => m.alert.id).filter(isNum));
  const alertTimeTitles = new Set(merged.map((m) => `${timeMs(m.alert.alarmTime)}|${(m.alert.alarmName ?? "").trim().toLowerCase()}`));
  const t = r.trip;
  const startMs = timeMs(t?.startTime);
  const endMs = timeMs(t?.endTime);
  const base = { severity: DASH, status: DASH, speed: DASH, location: DASH, lat: null, lon: null, evidence: DASH, mapLabel: "" };

  if (startMs !== Number.POSITIVE_INFINITY) {
    events.push({ ...base, key: "trip-start", kind: "trip", timeMs: startMs, time: ts(t?.startTime), title: "Trip started", location: place(r.locations?.start), sources: "Trip" });
  }
  for (const { alert: a, evidence, sources } of merged) {
    const pending = evidence.filter((e) => /pend|process|upload|request/i.test(e.status ?? "")).length;
    events.push({
      key: alertIdentity(a) ?? `alert-${events.length}`,
      kind: "alert",
      timeMs: timeMs(a.alarmTime),
      time: ts(a.alarmTime),
      title: [fmtText(a.alarmName), fmtText(a.kind)].filter((x) => x !== DASH).join(" · ") || "Alert",
      severity: fmtSeverity(a.severity, a.severityName),
      status: [humanize(a.handlingStatus), fmtText(a.handlingOutcome)].filter((x) => x !== DASH).join(" · ") || DASH,
      speed: fmtSpeed(a.speedKmh),
      location: fmtText(a.address) !== DASH ? fmtText(a.address) : fmtLatLon(a.lat, a.lon),
      lat: isValidCoord(a.lat, a.lon) ? (a.lat as number) : null,
      lon: isValidCoord(a.lat, a.lon) ? (a.lon as number) : null,
      evidence: evidence.length ? `${evidence.length}${pending ? ` (${pending} pending)` : ""}` : a.mediaStatus ? humanize(a.mediaStatus) : DASH,
      sources: sources.join(", "),
      mapLabel: "",
    });
  }
  for (const [i, e] of arr(r.timeline).entries()) {
    const ms = timeMs(e.time);
    const title = fmtText(e.title) !== DASH ? fmtText(e.title) : humanize(e.type);
    if (isNum(e.refId) && alertIds.has(e.refId)) continue;
    if (alertTimeTitles.has(`${ms}|${(e.title ?? "").trim().toLowerCase()}`)) continue;
    // The timeline's own trip start/end entry is already listed (same time, start/end wording).
    if (ms !== Number.POSITIVE_INFINITY && (ms === startMs || ms === endMs) && (TRIP_EDGE.test(e.type ?? "") || TRIP_EDGE.test(e.title ?? ""))) continue;
    events.push({
      ...base,
      key: `timeline-${i}`,
      kind: "timeline",
      timeMs: ms,
      time: ts(e.time),
      title: [title, fmtText(e.detail)].filter((x) => x !== DASH).join(" — ") || "Event",
      severity: fmtSeverity(e.severity),
      location: fmtLatLon(e.lat, e.lon),
      lat: isValidCoord(e.lat, e.lon) ? (e.lat as number) : null,
      lon: isValidCoord(e.lat, e.lon) ? (e.lon as number) : null,
      sources: "Timeline",
    });
  }
  if (endMs !== Number.POSITIVE_INFINITY) {
    events.push({ ...base, key: "trip-end", kind: "trip", timeMs: endMs, time: ts(t?.endTime), title: "Trip ended", location: place(r.locations?.end), sources: "Trip" });
  }
  const rank = (e: ReportEvent) => (e.key === "trip-start" ? 0 : e.key === "trip-end" ? 2 : 1);
  const ordered = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.timeMs - b.e.timeMs || rank(a.e) - rank(b.e) || a.i - b.i).map((x) => x.e);
  let n = 0;
  for (const e of ordered) {
    if (e.kind === "trip") e.mapLabel = e.key === "trip-start" ? "S" : "E";
    else if (e.lat !== null) e.mapLabel = INCIDENT_LABELS[n++] ?? "•";
  }
  return ordered;
}

// ── Sections ─────────────────────────────────────────────────────────────────

/** "1 parking (10 m 00 s) · 1 idling (3 m 00 s)" from the parts the server sent. */
function stopBreakdown(t: NonNullable<TripReportDto["trip"]>): string | undefined {
  const part = (n: unknown, secs: unknown, noun: string) => (isNum(n) ? `${fmtCount(n)} ${noun}${fmtDuration(secs) !== DASH ? ` (${fmtDuration(secs)})` : ""}` : null);
  return [part(t.parkingCount, t.parkingSeconds, "parking"), part(t.idlingCount, t.idlingStopSeconds, "idling")].filter(Boolean).join(" · ") || undefined;
}

function overview(r: TripReportDto): ReportSection {
  const t = r.trip ?? {};
  const s = r.safety;
  const idle = fmtDuration(t.idleSeconds);
  const idlePct = fmtPercent(t.idlePercent);
  const alertTotal = r.alerts?.total;
  return {
    id: "overview",
    letter: "A",
    title: "Trip overview",
    blocks: compact([
      cards([
        { label: "Status", value: fmtText(t.status) !== DASH ? humanize(t.status) : tripStatusLabel(t.inProgress) },
        { label: "Duration", value: fmtDuration(t.durationSeconds) },
        { label: "Distance (recorded)", value: fmtKm(r.mileage?.recordedDistanceKm) },
        { label: "Driving time", value: fmtDuration(t.drivingSeconds) },
        { label: "Idle", value: idle !== DASH ? idle : idlePct, sub: idle !== DASH && idlePct !== DASH ? `${idlePct} of trip` : undefined },
        isNum(s?.score) ? { label: "Safety score", value: fmtNumber(s?.score), sub: fmtText(s?.grade) !== DASH ? `Grade ${s?.grade}` : undefined } : { label: "Alerts", value: fmtCount(alertTotal) },
        { label: "Stops", value: fmtCount(t.stopCount), sub: stopBreakdown(t) },
      ]),
      !r.trip ? { kind: "note", tone: "warning", text: "Trip details were not included in the response." } : null,
    ]),
  };
}

function journey(r: TripReportDto, plan: RouteMapPlan | null): ReportSection {
  const l = r.locations;
  const stops = arr(l?.stops);
  const route = arr(l?.route);
  const unavailable = plan ? null : route.length === 1 ? "Only one valid GPS point was returned, so no route line can be drawn." : "GPS route data is unavailable for this trip.";
  return {
    id: "journey",
    letter: "B",
    title: "Journey & route",
    blocks: compact([
      { kind: "map", plan, unavailable },
      fields([
        ["Start point", place(l?.start)],
        ["Destination point", place(l?.end)],
        ["Stops listed", l?.stops ? fmtCount(stops.length) : DASH],
        ["Recorded GPS points", fmtCount(l?.pointCount)],
        ["Returned points", fmtCount(plan ? plan.meta.returnedPoints : l?.returnedPoints)],
        ["Map geometry points", plan ? fmtCount(plan.meta.plottedPoints) : DASH],
        ["Route complete", l?.pointsTruncated === true ? "No (truncated by the server)" : l?.pointsTruncated === false ? "Yes" : DASH],
      ]),
      l?.pointsTruncated === true ? { kind: "note", tone: "warning", text: `Partial route: the server returned ${fmtCount(l.returnedPoints ?? route.length)} of ${fmtCount(l.pointCount)} recorded points; the map shows only the returned points.` } : null,
      plan?.simplified ? { kind: "note", tone: "info", text: `Map geometry simplified for display: ${fmtCount(plan.meta.plottedPoints)} of ${fmtCount(plan.meta.validPoints)} valid points drawn to fit the map request limit (start and end kept). The underlying data is unchanged.` } : null,
      plan && plan.meta.invalidPoints > 0 ? { kind: "note", tone: "info", text: `${fmtCount(plan.meta.invalidPoints)} returned point(s) had missing or invalid coordinates and were not plotted.` } : null,
      stops.length
        ? {
            kind: "table",
            title: "Stops",
            columns: ["#", "Type", "Start", "End", "Location"],
            rows: stops.map((s, i) => [String(i + 1), humanize(s.stopType), ts(s.startTime), ts(s.endTime), fmtText(s.address) !== DASH ? fmtText(s.address) : fmtLatLon(s.lat, s.lon)]),
          }
        : null,
    ]),
  };
}

function vehicleDriver(r: TripReportDto): ReportSection | null {
  const v = r.vehicle;
  const d = r.driver;
  const p = d?.profile;
  const l = p?.licence;
  const s = d?.shift;
  const a = p?.currentAssignment;
  const deviceDiffers = v?.deviceName && !same(v.deviceName, v.vehicleNumber) && v.vehicleNumber;
  const vendorName = d?.vendorDriver?.name;
  const vendorDiffers = !!vendorName?.trim() && !!d?.name?.trim() && !same(vendorName, d.name);
  const vehicleBlock = v
    ? fields([
        ["Vehicle type", fmtText(v.vehicleType)],
        ["Make / model", [fmtText(v.make), fmtText(v.model)].filter((x) => x !== DASH).join(" ") || DASH],
        ["Year", fmtId(v.yearOfManufacture)],
        ["Colour", fmtText(v.color)],
        ["Passenger capacity", fmtCount(v.passengerCapacity)],
        ["Group", fmtText(v.groupName)],
        ["Device", deviceDiffers ? fmtText(v.deviceName) : DASH],
        ["Terminal no.", fmtText(v.terminalNo)],
        ["Device model", fmtText(v.deviceModel)],
        ["Insurance due", ts(v.insuranceDueAt)],
        ["Maintenance due", ts(v.maintenanceDueAt)],
        ["Service expires", ts(v.serviceExpiresAt)],
      ])
    : null;
  const driverBlock = d
    ? fields([
        ["Driver ID", fmtId(d.driverId)],
        ["Attribution", humanize(d.attribution)],
        ["Profile name", p?.name && !same(p.name, d.name) ? fmtText(p.name) : DASH],
        ["Profile status", humanize(p?.status)],
        ["Licence", [fmtText(l?.licenceClass), humanize(l?.status)].filter((x) => x !== DASH).join(" · ") || DASH],
        ["Licence expires", fmtDay(l?.expiresOn)],
        ["Current assignment", a ? [fmtText(a.deviceName ?? a.terminalNo), a.active === true ? "active" : a.active === false ? "inactive" : DASH].filter((x) => x !== DASH).join(" · ") || DASH : DASH],
        ["Vendor-recorded driver", vendorDiffers ? fmtText(vendorName) : DASH],
        ["Shift", s ? `${ts(s.startedAt)} → ${s.endedAt ? ts(s.endedAt) : "not ended"}` : DASH],
        ["Shift odometer", s && (isNum(s.startOdometerKm) || isNum(s.endOdometerKm)) ? `${fmtKm(s.startOdometerKm)} → ${fmtKm(s.endOdometerKm)}` : DASH],
        ["Shift note", fmtText(s?.note)],
      ])
    : null;
  const blocks = compact([
    vehicleBlock ? { kind: "text", label: "Vehicle", text: "" } : null,
    vehicleBlock,
    driverBlock ? { kind: "text", label: "Driver", text: "" } : null,
    driverBlock,
    vendorDiffers ? { kind: "note", tone: "warning", text: `The GPS vendor recorded "${vendorName!.trim()}" as the driver, which differs from the assigned driver "${d!.name!.trim()}".` } : null,
  ]);
  return blocks.length ? { id: "vehicle-driver", letter: "C", title: "Vehicle & driver", blocks } : null;
}

function signedDelay(v: unknown) {
  if (!isNum(v)) return DASH;
  if (v === 0) return "On time";
  return v > 0 ? `${fmtDuration(v)} late` : `${fmtDuration(-v)} early`;
}

function dispatch(r: TripReportDto): ReportSection | null {
  const d = r.dispatch;
  if (!d) return null;
  const block = fields([
    ["Dispatch", [fmtId(d.id), fmtText(d.title)].filter((x) => x !== DASH).join(" · ") || DASH],
    ["Route", d.origin || d.destination ? `${fmtText(d.origin)} → ${fmtText(d.destination)}` : DASH],
    ["Status", humanize(d.status)],
    ["Scheduled", d.scheduledStart || d.scheduledEnd ? `${ts(d.scheduledStart)} → ${ts(d.scheduledEnd)}` : DASH],
    ["Actual", d.startedAt || d.completedAt ? `${ts(d.startedAt)} → ${ts(d.completedAt)}` : DASH],
    ["Start delay", signedDelay(d.startDelaySeconds)],
  ]);
  return block ? { id: "dispatch", letter: "D", title: "Dispatch", blocks: [block] } : null;
}

/** Values that don't agree with each other, described as supplied (never corrected). */
export function mileageConsistencyNotes(r: TripReportDto): string[] {
  const m = r.mileage;
  const notes: string[] = [];
  if (!m) return notes;
  const differs = (a: number, b: number, abs: number, rel: number) => Math.abs(a - b) > Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)));
  if (isNum(m.odometerStartKm) && isNum(m.odometerEndKm) && isNum(m.odometerDistanceKm) && differs(m.odometerEndKm - m.odometerStartKm, m.odometerDistanceKm, 0.5, 0.05)) {
    notes.push(`Odometer readings ${fmtKm(m.odometerStartKm)} → ${fmtKm(m.odometerEndKm)} do not match the reported odometer distance ${fmtKm(m.odometerDistanceKm)}.`);
  }
  const dist = [
    ["recorded", m.recordedDistanceKm],
    ["GPS", m.gpsDistanceKm],
    ["odometer", m.odometerDistanceKm],
  ].filter((x): x is [string, number] => isNum(x[1]));
  for (let i = 0; i < dist.length; i++)
    for (let j = i + 1; j < dist.length; j++)
      if (differs(dist[i][1], dist[j][1], 1, 0.25)) notes.push(`The ${dist[i][0]} distance (${fmtKm(dist[i][1])}) and ${dist[j][0]} distance (${fmtKm(dist[j][1])}) differ substantially.`);
  const route = arr(r.locations?.route).filter((p) => isNum(p.mileageKm));
  if (route.length >= 2 && isNum(m.odometerStartKm)) {
    const first = route[0].mileageKm as number;
    const last = route[route.length - 1].mileageKm as number;
    if (differs(first, m.odometerStartKm, 5, 0.1)) notes.push(`Route point mileage (${fmtKm(first)} → ${fmtKm(last)}) is on a different scale from the odometer (${fmtKm(m.odometerStartKm)} at start); the units may differ.`);
  }
  return notes;
}

function mileage(r: TripReportDto): ReportSection | null {
  const m = r.mileage;
  if (!m) return null;
  const route = arr(r.locations?.route).filter((p) => isNum(p.mileageKm));
  const notes = mileageConsistencyNotes(r);
  const blocks = compact([
    cards([
      { label: "Recorded distance", value: fmtKm(m.recordedDistanceKm) },
      { label: "GPS distance", value: fmtKm(m.gpsDistanceKm) },
      { label: "Odometer distance", value: fmtKm(m.odometerDistanceKm) },
      { label: "Est. idle fuel", value: fmtLitres(m.estimatedIdleFuelLitres) },
    ]),
    fields([
      ["Odometer at start", fmtKm(m.odometerStartKm)],
      ["Odometer at end", fmtKm(m.odometerEndKm)],
      ["Current odometer", fmtKm(m.currentOdometerKm)],
      ["Km per driving hour", fmtNumber(m.kmPerDrivingHour)],
      ["Idle fuel rate (report option)", isNum(r.options?.idleLitresPerHour) ? `${fmtNumber(r.options!.idleLitresPerHour, 2)} L/h` : DASH],
      ["Route mileage (first → last point)", route.length >= 2 ? `${fmtKm(route[0].mileageKm)} → ${fmtKm(route[route.length - 1].mileageKm)}` : DASH],
    ]),
    { kind: "note", tone: "info", text: "Recorded, GPS and odometer distances come from different sources and are shown separately. No fuel price is supplied, so no fuel cost is shown." },
    notes.length ? { kind: "note", tone: "warning", text: `Data check — shown exactly as supplied and flagged for backend validation: ${notes.join(" ")}` } : null,
    arr(m.vendorDaily).length
      ? {
          kind: "table",
          title: "Vendor daily mileage",
          columns: ["Period start", "Period end", "Distance", "Start mileage", "End mileage"],
          rows: arr(m.vendorDaily).map((d) => [fmtDay(d.periodStart), fmtDay(d.periodEnd), fmtKm(d.distanceKm), fmtKm(d.startMileageKm), fmtKm(d.endMileageKm)]),
        }
      : null,
  ]);
  return { id: "mileage", letter: "E", title: "Mileage & fuel", blocks };
}

function speed(r: TripReportDto): ReportSection | null {
  const s = r.speed;
  if (!s) return null;
  const overs = arr(s.overspeeds);
  const bands = arr(s.bands);
  const limit = isNum(s.speedLimitKmh) ? s.speedLimitKmh : r.options?.speedLimitKmh;
  const blocks = compact([
    cards([
      { label: "Max speed", value: fmtSpeed(s.maxSpeedKmh) },
      { label: "Average speed", value: fmtSpeed(s.avgSpeedKmh) },
      { label: "Avg moving speed", value: fmtSpeed(s.avgMovingSpeedKmh) },
      { label: "Speed limit (configured)", value: fmtSpeed(limit) },
      { label: "Overspeed episodes", value: fmtCount(s.overspeedCount) },
      { label: "Time over limit", value: fmtDuration(s.overspeedSeconds) },
    ]),
    bands.length ? { kind: "bars", title: "Time in speed bands", items: bands.map((b) => ({ label: fmtText(b.band), percent: isNum(b.percent) ? b.percent : null, value: [fmtPercent(b.percent), fmtDuration(b.seconds)].filter((x) => x !== DASH).join(" · ") || DASH })) } : null,
    overs.length
      ? {
          kind: "table",
          title: "Overspeed episodes",
          columns: ["#", "Start", "End", "Duration", "Max speed", "Location"],
          rows: overs.map((o, i) => [String(i + 1), ts(o.start), ts(o.end), fmtDuration(o.durationSeconds), fmtSpeed(o.maxSpeedKmh), fmtLatLon(o.lat, o.lon)]),
        }
      : null,
  ]);
  return blocks.length ? { id: "speed", letter: "F", title: "Speed & driving analysis", blocks } : null;
}

function safety(r: TripReportDto): ReportSection | null {
  const s = r.safety;
  if (!s) return null;
  const items = [
    { label: "Safety events", value: fmtCount(s.safetyEvents) },
    { label: "Severe events", value: fmtCount(s.severe) },
    { label: "Penalty points", value: fmtCount(s.penaltyPoints) },
    { label: "Events per 100 km", value: fmtNumber(s.eventsPer100Km, 2) },
  ].filter((c) => c.value !== DASH);
  const score = fmtNumber(s.score);
  if (score === DASH && !s.grade && !s.rating && !items.length) return null;
  return { id: "safety", letter: "G", title: "Safety summary", blocks: [{ kind: "score", score, grade: fmtText(s.grade), rating: humanize(s.rating), items }] };
}

function events(r: TripReportDto, list: ReportEvent[]): ReportSection | null {
  const present = ALERT_SOURCES.filter(([k]) => r[k]);
  if (!present.length && !list.length) return null;
  const breakdown = present.flatMap(([k, label]) => {
    const s = r[k] as TripAlertSection;
    return [...arr(s.byType).map((c) => [label, "Type", fmtText(c.label ?? c.key), fmtCount(c.count)]), ...arr(s.bySeverity).map((c) => [label, "Severity", fmtText(c.label ?? c.key), fmtCount(c.count)])];
  });
  const truncated = present.filter(([k]) => (r[k] as TripAlertSection).truncated === true).map(([, l]) => l);
  return {
    id: "events",
    letter: "H",
    title: "Alerts, incidents & events",
    blocks: compact([
      present.length
        ? {
            kind: "table",
            title: "Server totals by section",
            columns: ["Section", "Total", "Open", "Resolved", "Dismissed", "False positives", "Severe"],
            rows: present.map(([k, label]) => {
              const s = r[k] as TripAlertSection;
              return [label, fmtCount(s.total), fmtCount(s.open), fmtCount(s.resolved), fmtCount(s.dismissed), fmtCount(s.falsePositives), fmtCount(s.severe)];
            }),
            note: "Totals are the server's own per section. They are not added together: one event can be listed in several sections.",
          }
        : null,
      truncated.length ? { kind: "note", tone: "warning", text: `The server truncated the event list for ${truncated.join(", ")}; the totals above are complete, the list below is partial.` } : null,
      breakdown.length ? { kind: "table", title: "Breakdown", columns: ["Section", "By", "Value", "Count"], rows: breakdown } : null,
      list.length
        ? {
            kind: "table",
            title: `Event list (${list.filter((e) => e.kind !== "trip").length} events, chronological)`,
            columns: ["Map", "Time", "Event", "Severity", "Status", "Speed", "Location", "Evidence", "Source"],
            rows: list.map((e) => [e.mapLabel || DASH, e.time, e.title, e.severity, e.status, e.speed, e.location, e.evidence, e.sources]),
            widths: { 0: 12 },
          }
        : null,
    ]),
  };
}

function geofencePassengers(r: TripReportDto): ReportSection | null {
  const g = r.geofences;
  const p = r.passengers;
  const gEvents = arr(g?.events);
  const geoMeaningful = !!g && ((isNum(g.total) && g.total > 0) || gEvents.length > 0);
  const visits = arr(p?.visits);
  const pAlerts = arr(p?.alerts);
  const paxMeaningful = !!p && (visits.length > 0 || pAlerts.length > 0 || [p.stopVisits, p.maxOnboard, p.totalBoarded, p.totalAlighted].some(isNum));
  if (!geoMeaningful && !paxMeaningful) return null;
  const byType = g?.byType && typeof g.byType === "object" ? Object.entries(g.byType) : [];
  return {
    id: "geofence-passengers",
    letter: "I",
    title: "Geofence & passenger details",
    blocks: compact([
      geoMeaningful ? { kind: "text", label: "Geofences", text: "" } : null,
      geoMeaningful
        ? cards([{ label: "Geofence events", value: fmtCount(g!.total) }, ...byType.map(([k, v]) => ({ label: humanize(k), value: fmtCount(v) }))])
        : null,
      geoMeaningful && g!.truncated === true ? { kind: "note", tone: "warning", text: `Partial list: ${gEvents.length} of ${fmtCount(g!.total)} geofence events returned.` } : null,
      gEvents.length
        ? {
            kind: "table",
            columns: ["Time", "Geofence", "Event", "Vehicle / device", "Location", "Speed", "Duration"],
            rows: gEvents.map((e) => [ts(e.eventTime), fmtText(e.geofenceName), humanize(e.eventType), fmtText(e.deviceName ?? e.terminalNo), fmtLatLon(e.lat, e.lon), fmtSpeed(e.speedKmh), fmtDuration(e.durationSec)]),
          }
        : null,
      paxMeaningful ? { kind: "text", label: "Passengers", text: "" } : null,
      paxMeaningful
        ? cards([
            { label: "Bus capacity", value: fmtCount(p!.busCapacity) },
            { label: "Stop visits", value: fmtCount(p!.stopVisits) },
            { label: "Max on board", value: fmtCount(p!.maxOnboard) },
            { label: "Boarded", value: fmtCount(p!.totalBoarded) },
            { label: "Alighted", value: fmtCount(p!.totalAlighted) },
          ])
        : null,
      visits.length
        ? {
            kind: "table",
            title: "Stop visits",
            columns: ["Time", "Stop", "Boarded", "Alighted", "On board", "Sensor count"],
            rows: visits.map((v) => [ts(v.visitTime), fmtText(v.stopName) !== DASH ? fmtText(v.stopName) : fmtLatLon(v.lat, v.lon), fmtCount(v.boarded), fmtCount(v.alighted), fmtCount(v.actualCount), fmtCount(v.sensorCount)]),
          }
        : null,
      pAlerts.length
        ? {
            kind: "table",
            title: "Passenger alerts",
            columns: ["Time", "Type", "Stop", "Capacity", "Actual", "Sensor", "Difference", "Over capacity by"],
            rows: pAlerts.map((a) => [ts(a.stopVisitTime), humanize(a.alertType), fmtText(a.stopName), fmtCount(a.busCapacity), fmtCount(a.actualCount), fmtCount(a.sensorCount), fmtCount(a.difference), fmtCount(a.overCapacityBy)]),
          }
        : null,
    ]),
  };
}

const ALCOHOL_STATUS: Record<string, string> = { DETECTED: "Detected", NOT_DETECTED: "Not detected", INVALID_READING: "Invalid reading", NO_READING: "No reading" };
const primitive = (v: unknown) => (v === null || v === undefined ? DASH : typeof v === "boolean" ? fmtBool(v) : typeof v === "number" || typeof v === "string" ? fmtText(v) : DASH);

/** `checklist.items` is a string in the spec: a table only if it parses to a JSON array, otherwise shown as text. */
export function checklistItemsBlock(items: TripChecklist["items"]): Block | null {
  if (typeof items !== "string" || !items.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(items);
  } catch {
    return { kind: "text", label: "Checklist items (as sent)", text: items.trim() };
  }
  if (Array.isArray(parsed) && parsed.length) {
    if (parsed.every((x) => typeof x !== "object" || x === null)) return { kind: "table", title: "Checklist items", columns: ["#", "Item"], rows: parsed.map((x, i) => [String(i + 1), primitive(x)]) };
    const objs = parsed.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x));
    const keys = [...new Set(objs.flatMap((o) => Object.keys(o).filter((k) => typeof o[k] !== "object" || o[k] === null)))].slice(0, 6);
    if (keys.length) return { kind: "table", title: "Checklist items", columns: keys.map((k) => humanize(k.replace(/([a-z])([A-Z])/g, "$1_$2"))), rows: objs.map((o) => keys.map((k) => primitive(o[k]))) };
  }
  return { kind: "text", label: "Checklist items (as sent)", text: items.trim() };
}

function compliance(r: TripReportDto, ctx: SectionContext): ReportSection {
  const merged = mergeAlertItems(r);
  const evidence = merged.flatMap((m) => m.evidence.map((e) => ({ e, alert: m.alert })));
  const checks = r.alcoholChecks;
  const c = r.checklist;
  const media = r.media;
  const videos = r.videoFiles;
  const countBy = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((acc, x) => ((acc[x] = (acc[x] ?? 0) + 1), acc), {})).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ");
  const alcoholStatus = !checks ? "Not included in this report" : !checks.length ? "No checks recorded for this trip" : countBy(checks.map((x) => (x.status ? (ALCOHOL_STATUS[x.status] ?? x.status) : "Unknown status")));
  const checklistStatus = !c ? "No checklist submitted" : c.allPassed === true ? "Submitted · all items passed" : c.allPassed === false ? `Submitted · ${fmtCount(c.failedCount)} item(s) failed` : "Submitted";
  const alertSectionsIncluded = ALERT_SOURCES.some(([k]) => r[k]);
  const evidenceStatus = !evidence.length ? (!alertSectionsIncluded ? "Not included in this report" : merged.length ? "No evidence attached to the alerts" : "No alerts recorded") : `${evidence.length} item(s): ${countBy(evidence.map(({ e }) => humanize(e.status) !== DASH ? humanize(e.status) : "Status not reported"))}`;
  const mediaStatus = (v: unknown[] | null | undefined, noun: string) => (!v ? "Not included in this report" : !v.length ? `No trip-level ${noun} recorded` : `${v.length} item(s)`);
  return {
    id: "compliance",
    letter: "J",
    title: "Compliance & evidence",
    blocks: compact([
      {
        kind: "table",
        title: "Summary",
        columns: ["Item", "Status"],
        rows: [
          ["Alcohol checks", alcoholStatus],
          ["Driver checklist", checklistStatus],
          ["Alert evidence", evidenceStatus],
          ["Trip media (images)", mediaStatus(media, "media")],
          ["Trip video files", mediaStatus(videos, "video files")],
        ],
        note: evidence.length && media && !media.length ? "Alert evidence is attached to individual alerts; the trip-level media list is a separate, empty list." : undefined,
        widths: { 0: 44 },
      },
      checks?.length
        ? { kind: "table", title: "Alcohol checks", columns: ["Time", "Sensor", "Raw value", "Status"], rows: checks.map((x) => [ts(x.time), fmtText(x.sensorId), fmtText(x.rawValue), x.status ? (ALCOHOL_STATUS[x.status] ?? fmtText(x.status)) : DASH]), note: "Raw sensor values as reported; no concentration is derived." }
        : null,
      c
        ? fields([
            ["Checklist submitted", ts(c.submittedAt)],
            ["Failed items", fmtCount(c.failedCount)],
            ["Checklist note", fmtText(c.note)],
          ])
        : null,
      c ? checklistItemsBlock(c.items) : null,
      evidence.length
        ? {
            kind: "table",
            title: "Evidence index",
            columns: ["Alert", "Alert time", "Type", "Channel", "Status", "Size", "Length", "Link"],
            rows: evidence.map(({ e, alert }) => [fmtText(alert.alarmName) !== DASH ? fmtText(alert.alarmName) : fmtId(alert.id), ts(alert.alarmTime), fmtText(e.mediaType), fmtId(e.channel), humanize(e.status), isNum(e.sizeBytes) ? `${fmtNumber(e.sizeBytes / 1024, 1)} KB` : DASH, isNum(e.durationMs) ? fmtDuration(e.durationMs / 1000) : DASH, linkCell(e.url, "Open evidence", ctx)]),
          }
        : null,
      arr(media).length
        ? {
            kind: "table",
            title: "Trip media",
            columns: ["ID", "Channel", "Type", "Trigger code", "Captured", "Location", "Preview"],
            rows: arr(media).map((x) => [fmtId(x.id), fmtId(x.channel), fmtText(x.mediaType), fmtId(x.triggerType), ts(x.capturedAt ?? x.startTime), fmtLatLon(x.lat, x.lon), linkCell(x.previewUrl, "Open preview", ctx)]),
          }
        : null,
      arr(videos).length
        ? {
            kind: "table",
            title: "Trip video files",
            columns: ["ID", "Channel", "Begin", "End", "Data type", "Stream type", "Size"],
            rows: arr(videos).map((x) => [fmtId(x.id), fmtId(x.channel), ts(x.beginTime), ts(x.endTime), fmtId(x.dataType), fmtId(x.streamType), isNum(x.fileSizeMb) ? `${fmtNumber(x.fileSizeMb, 2)} MB` : DASH]),
          }
        : null,
    ]),
  };
}

export function buildReportDocument(r: TripReportDto, ctx: SectionContext = {}): ReportDocument {
  const list = buildEventList(r);
  const plan = buildRouteMapPlan(
    r,
    list.filter((e) => e.kind !== "trip" && e.lat !== null).map((e) => ({ lat: e.lat, lon: e.lon, title: e.title }))
  );
  // Letters follow the visible sections, so a hidden optional section leaves no gap (A, B, C, D, …).
  const sections = [overview(r), journey(r, plan), vehicleDriver(r), dispatch(r), mileage(r), speed(r), safety(r), events(r, list), geofencePassengers(r), compliance(r, ctx)]
    .filter((s): s is ReportSection => !!s)
    .map((s, i) => ({ ...s, letter: "ABCDEFGHIJ"[i] }));
  return { header: header(r), sections, events: list, map: plan };
}

export const cellText = (c: Cell) => (typeof c === "string" ? c : c.text);
