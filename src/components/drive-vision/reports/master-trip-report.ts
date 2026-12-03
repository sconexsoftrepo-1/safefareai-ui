import type { MasterTripReportDto, PlannedPlace } from "@/features/drive-vision/api/types-journey";
import type { TripReportDto } from "@/features/drive-vision/api/types-trip-report";
import { buildReportDocument, type Block, type ReportDocument, type ReportSection, type SectionContext } from "./trip-report-sections";
import { DASH, fmtBool, fmtCount, fmtDuration, fmtId, fmtKm, fmtLatLon, fmtLitres, fmtPercent, fmtSpeed, fmtText, formatTripReportRange, formatTripReportTimestamp as ts, isNum } from "./trip-reports-model";

/**
 * Master Trip Report (GET /reports/master-trips/{id}) as a report document, so the existing report view and PDF
 * generator render it. The vehicle … timeline sections share their shapes with the single-trip report and are built
 * by buildReportDocument; the master-trip-only parts (Master Trip, Times, Driving & idle analysis, GPS trips and
 * tracking gaps) are added here. Pure: unit-tested.
 *
 * Window: GPS departure → GPS arrival with the backend's driver-time fallbacks (`times.windowStart/End` and their
 * sources) — distinct from the journey detail's Start Trip → Complete Trip window. Nothing is derived: every value is
 * the backend's, missing values are left out, and empty sections say so.
 */

export const MASTER_REPORT_TITLE = "SAFEFARE AI — MASTER TRIP REPORT";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const arr = <T>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);
const humanize = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : DASH);
const fields = (rows: [string, string][]): Block | null => {
  const kept = rows.filter(([, v]) => v !== DASH);
  return kept.length ? { kind: "fields", rows: kept } : null;
};
const compact = (blocks: (Block | null | undefined | false)[]): Block[] => blocks.filter((b): b is Block => !!b);
const place = (p: PlannedPlace | null | undefined) => {
  if (!p) return DASH;
  const label = fmtText(p.label);
  const coords = fmtLatLon(p.lat, p.lon);
  const radius = isNum(p.radiusM) ? `radius ${Math.round(p.radiusM)} m` : null;
  return [label !== DASH ? label : null, coords !== DASH ? coords : null, radius].filter(Boolean).join(" · ") || DASH;
};
const signedDelay = (v: unknown) => (isNum(v) ? `${v < 0 ? "early by " : v > 0 ? "late by " : ""}${fmtDuration(Math.abs(v))}` : DASH);
const source = (v: unknown) => (typeof v === "string" && v.trim() ? ` (${humanize(v).toLowerCase()})` : "");

/** The shared sections' input: the master trip window stands in for the single trip. Only documented fields are mapped. */
export function masterAsTripReport(r: MasterTripReportDto): TripReportDto {
  const m = r.masterTrip ?? {};
  const t = r.times ?? {};
  const totals = r.totals ?? {};
  return {
    generatedAt: r.generatedAt,
    options: r.options,
    trip: {
      tripId: m.masterTripId ?? null,
      startTime: t.windowStart ?? null,
      endTime: t.windowEnd ?? null,
      inProgress: m.inProgress ?? null,
      status: m.status ?? null,
      durationSeconds: totals.durationSeconds ?? null,
      drivingSeconds: totals.drivingSeconds ?? null,
      idleSeconds: totals.idleSeconds ?? null,
      idlePercent: totals.idlePercent ?? null,
    },
    vehicle: r.vehicle,
    driver: r.driver,
    // The dispatch is the master trip itself: shown in the Master Trip section instead.
    dispatch: null,
    locations: r.locations,
    mileage: r.mileage,
    speed: r.speed,
    safety: r.safety,
    alerts: r.alerts,
    alarms: r.alarms,
    platformAlerts: r.platformAlerts,
    geofences: r.geofences,
    passengers: r.passengers,
    alcoholChecks: r.alcoholChecks,
    checklist: r.checklist,
    media: r.media,
    videoFiles: r.videoFiles,
    timeline: r.timeline,
  };
}

function masterTripSection(r: MasterTripReportDto): ReportSection {
  const m = r.masterTrip;
  const blocks = compact([
    m
      ? fields([
          ["Master Trip ID", fmtId(m.masterTripId)],
          ["Dispatch", [fmtId(m.dispatchId), fmtText(m.title)].filter((x) => x !== DASH).join(" · ") || DASH],
          ["Dispatch status", humanize(m.status)],
          ["GPS status", humanize(m.gpsStatus)],
          ["GPS checked", ts(m.gpsCheckedAt)],
          ["GPS automation", fmtBool(m.gpsAutomation, "On", "Off")],
          ["Started", fmtBool(m.started)],
          ["In progress", fmtBool(m.inProgress)],
          ["Origin", place(m.origin)],
          ["Destination", place(m.destination)],
          ["Route notes", fmtText(m.routeNotes)],
        ])
      : null,
    !m ? { kind: "note", tone: "warning", text: "Master trip details were not included in the response." } : null,
  ]);
  return { id: "master-trip", letter: "", title: "Master trip", blocks };
}

function timesSection(r: MasterTripReportDto): ReportSection | null {
  const t = r.times;
  if (!t) return null;
  const block = fields([
    ["Reporting time", ts(t.reportingTime)],
    ["Scheduled", t.scheduledStart || t.scheduledEnd ? `${ts(t.scheduledStart)} → ${ts(t.scheduledEnd)}` : DASH],
    ["Start Trip (driver)", ts(t.driverStartedAt)],
    ["GPS departure", ts(t.systemStartedAt)],
    ["Start method", humanize(t.startMethod)],
    ["Started", ts(t.startedAt)],
    ["Complete Trip (driver)", ts(t.driverCompletedAt)],
    ["GPS arrival", ts(t.systemCompletedAt)],
    ["Completion method", humanize(t.completionMethod)],
    ["Completed", ts(t.completedAt)],
    ["Report window start", t.windowStart ? `${ts(t.windowStart)}${source(t.windowStartSource)}` : DASH],
    ["Report window end", t.windowEnd ? `${ts(t.windowEnd)}${source(t.windowEndSource)}` : DASH],
    ["Start vs schedule", signedDelay(t.startDelaySeconds)],
    ["End vs schedule", signedDelay(t.endDelaySeconds)],
  ]);
  return {
    id: "times",
    letter: "",
    title: "Times",
    blocks: compact([block, { kind: "note", tone: "info", text: "The report window runs from GPS departure to GPS arrival; where GPS has no answer the backend falls back to the driver's Start / Complete Trip times (source shown in brackets)." }]),
  };
}

function drivingIdleSection(r: MasterTripReportDto): ReportSection | null {
  const x = r.totals;
  if (!x) return null;
  const items = [
    { label: "Distance", value: fmtKm(x.distanceKm) },
    { label: "Duration", value: fmtDuration(x.durationSeconds) },
    { label: "Driving", value: fmtDuration(x.drivingSeconds) },
    { label: "Idle", value: fmtDuration(x.idleSeconds), sub: isNum(x.idlePercent) ? fmtPercent(x.idlePercent) : undefined },
    { label: "Tracking gaps", value: fmtDuration(x.gapSeconds), sub: isNum(x.gapCount) ? `${fmtCount(x.gapCount)} gap(s)` : undefined },
    { label: "Estimated idle fuel", value: fmtLitres(x.estimatedIdleFuelLitres), sub: isNum(r.options?.idleLitresPerHour) ? `at ${r.options!.idleLitresPerHour} L/h` : undefined },
  ].filter((c) => c.value !== DASH);
  const more = fields([
    ["Odometer", isNum(x.odometerStartKm) || isNum(x.odometerEndKm) ? `${fmtKm(x.odometerStartKm)} → ${fmtKm(x.odometerEndKm)}` : DASH],
    ["Odometer distance", fmtKm(x.odometerDistanceKm)],
    ["Max speed", fmtSpeed(x.maxSpeedKmh)],
    ["Average speed", fmtSpeed(x.avgSpeedKmh)],
    ["Average moving speed", fmtSpeed(x.avgMovingSpeedKmh)],
    ["GPS points", isNum(x.pointCount) ? `${fmtCount(x.pointCount)}${x.pointsTruncated ? " (route truncated)" : ""}` : DASH],
    ["GPS trips", fmtCount(x.gpsTripCount)],
  ]);
  const blocks = compact([
    items.length ? { kind: "cards", items } : null,
    more,
    isNum(x.estimatedIdleFuelLitres) ? { kind: "note", tone: "info", text: "Idle fuel is the backend's estimate (idle time × the litres-per-hour option), not a measured value." } : null,
  ]);
  return blocks.length ? { id: "driving-idle", letter: "", title: "Driving & idle analysis", blocks } : null;
}

function gpsTripsSection(r: MasterTripReportDto): ReportSection {
  const trips = arr(r.gpsTrips);
  const gaps = arr(r.gaps);
  return {
    id: "gps-trips",
    letter: "",
    title: "GPS trips & tracking gaps",
    blocks: compact([
      trips.length
        ? {
            kind: "table",
            title: "GPS trips",
            columns: ["Trip", "Start", "End", "Overlap", "Coverage", "Distance", "Driving", "Idle", "Max speed", "Driver"],
            rows: trips.map((g) => [
              fmtId(g.tripId),
              ts(g.startTime),
              g.inProgress ? "In progress" : ts(g.endTime),
              g.overlapStart || g.overlapEnd ? `${ts(g.overlapStart)} → ${ts(g.overlapEnd)}` : DASH,
              humanize(g.coverage),
              fmtKm(g.distanceKm),
              fmtDuration(g.drivingSeconds),
              fmtDuration(g.idleSeconds),
              fmtSpeed(g.maxSpeedKmh),
              fmtText(g.driverName),
            ]),
          }
        : { kind: "note", tone: "info", text: r.gpsTrips ? "No GPS trips were recorded in the report window." : "GPS trips were not included in the response." },
      gaps.length
        ? { kind: "table", title: "Tracking gaps", columns: ["From", "To", "Length", "Last location"], rows: gaps.map((g) => [ts(g.from), ts(g.to), fmtDuration(g.seconds), fmtLatLon(g.lat, g.lon)]) }
        : { kind: "note", tone: "info", text: r.gaps ? "No tracking gaps in the report window." : "Tracking gaps were not included in the response." },
    ]),
  };
}

/** The full master trip report document: master-trip sections first, then the shared sections, re-lettered. */
export function buildMasterTripReportDocument(r: MasterTripReportDto, ctx: SectionContext = {}): ReportDocument {
  const base = buildReportDocument(masterAsTripReport(r), ctx);
  const shared = (id: ReportSection["id"]) => base.sections.find((s) => s.id === id) ?? null;
  const ordered = [
    masterTripSection(r),
    timesSection(r),
    shared("overview"),
    drivingIdleSection(r),
    shared("journey"),
    shared("vehicle-driver"),
    shared("mileage"),
    shared("speed"),
    shared("safety"),
    gpsTripsSection(r),
    shared("events"),
    shared("geofence-passengers"),
    shared("compliance"),
  ]
    .filter((s): s is ReportSection => !!s)
    .map((s, i) => ({ ...s, letter: LETTERS[i] ?? "" }));
  const t = r.times;
  return {
    ...base,
    header: {
      ...base.header,
      title: MASTER_REPORT_TITLE,
      tripId: fmtId(r.masterTrip?.masterTripId),
      period: formatTripReportRange(t?.windowStart, t?.windowEnd, r.masterTrip?.inProgress),
      labels: { id: "Master Trip ID", period: "Report window", subject: "Master trip" },
    },
    sections: ordered,
  };
}

/** "master-trip-396-AP31Z0044-2026-11-30.pdf" — ids and dates from the report only. */
export function masterTripReportFileName(r: MasterTripReportDto, fallbackId: number): string {
  const id = isNum(r.masterTrip?.masterTripId) ? Math.round(r.masterTrip!.masterTripId!) : fallbackId;
  const vehicle = (r.vehicle?.vehicleNumber ?? r.vehicle?.deviceName ?? "").replace(/[^A-Za-z0-9-]+/g, "").slice(0, 24);
  const day = /^(\d{4}-\d{2}-\d{2})/.exec(r.times?.windowStart ?? r.times?.scheduledStart ?? "")?.[1];
  return ["master-trip", String(id), vehicle || null, day ?? null].filter(Boolean).join("-") + ".pdf";
}
