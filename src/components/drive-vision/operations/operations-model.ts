import type { DispatchDto, DispatchRequest, LeaveCreateRequest, LeaveType, Waypoint } from "@/features/drive-vision/api/types";
import { DISPATCH_MAX_WAYPOINTS, LEAVE_TYPES } from "@/features/drive-vision/api/types";
import type { Errors } from "../settings/settings-model";
import { dateToIstInput, istInputToDate } from "../trips/track-model";
import { isIsoDate } from "../drivers/drivers-model";
import { formatDateTime, formatWeekday } from "@/features/drive-vision/utils/format";

/**
 * Client checks mirroring DispatchRequest and LeaveRequest. Times are entered in fleet time (IST)
 * via datetime-local inputs and sent as ISO instants. Pure: unit-tested.
 */

export type DispatchField =
  | "deviceId"
  | "driverId"
  | "title"
  | "origin"
  | "destination"
  | "routeNotes"
  | "instructions"
  | "reportingTime"
  | "scheduledStart"
  | "scheduledEnd"
  | "originLat"
  | "destinationLat"
  | "originRadiusM"
  | "destinationRadiusM"
  | "destinationDwellSeconds"
  | "waypoints"
  | "routePolyline";

/** A located place chosen with Google Places (or entered as coordinates when Maps is disabled). */
export interface FormPoint {
  lat: number;
  lon: number;
  placeId: string | null;
}

/** The calculated route preview sent with the dispatch (null = not calculated for the current places). */
export interface FormRoute {
  polyline: string | null;
  distanceM: number | null;
  durationS: number | null;
  /** routeSignature() of the places the route was calculated for; a different current signature = outdated route. */
  forPlaces?: string;
}

/** The places a route depends on, in order: origin, waypoints, destination (coordinates and Place IDs). */
export function routeSignature(form: Pick<DispatchForm, "originPoint" | "destinationPoint" | "waypoints">): string {
  const p = (x: { lat: number; lon: number; placeId?: string | null } | null) => (x ? [x.lat, x.lon, x.placeId ?? null] : null);
  return JSON.stringify([p(form.originPoint), form.waypoints.map((w) => p(w)), p(form.destinationPoint)]);
}

/** The form's route was calculated for other places than the current ones (it must be recalculated or cleared). */
export function routeIsStale(form: Pick<DispatchForm, "route" | "originPoint" | "destinationPoint" | "waypoints">): boolean {
  return !!form.route && form.route.forPlaces !== undefined && form.route.forPlaces !== routeSignature(form);
}

export interface DispatchForm {
  deviceId: string;
  driverId: string;
  title: string;
  origin: string;
  destination: string;
  routeNotes: string;
  instructions: string;
  /** IST "YYYY-MM-DDTHH:mm"; "" = not sent. */
  reportingTime: string;
  scheduledStart: string;
  scheduledEnd: string;
  originPoint: FormPoint | null;
  destinationPoint: FormPoint | null;
  waypoints: Waypoint[];
  route: FormRoute | null;
  /** Whole metres 20-5000; "" = server default. */
  originRadiusM: string;
  destinationRadiusM: string;
  /** Whole seconds 10-3600; "" = server default. */
  destinationDwellSeconds: string;
  /** The loaded dispatch had waypoints: an emptied list is then sent as [] so the edit clears them. */
  hadWaypoints?: boolean;
}

export const EMPTY_DISPATCH_FORM: DispatchForm = {
  deviceId: "",
  driverId: "",
  title: "",
  origin: "",
  destination: "",
  routeNotes: "",
  instructions: "",
  reportingTime: "",
  scheduledStart: "",
  scheduledEnd: "",
  originPoint: null,
  destinationPoint: null,
  waypoints: [],
  route: null,
  originRadiusM: "",
  destinationRadiusM: "",
  destinationDwellSeconds: "",
};

export const DISPATCH_MAX: Partial<Record<"title" | "origin" | "destination" | "routeNotes" | "instructions", number>> = { title: 150, origin: 300, destination: 300, routeNotes: 1000, instructions: 1000 };
export const ROUTE_POLYLINE_MAX = 100_000;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (lat: unknown, lon: unknown, placeId: unknown): FormPoint | null => (num(lat) && num(lon) ? { lat, lon, placeId: typeof placeId === "string" && placeId ? placeId : null } : null);
const intText = (v: unknown) => (num(v) ? String(Math.round(v)) : "");
const coordOk = (p: FormPoint | null) => p === null || (Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);

const toInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dateToIstInput(d);
};

export function dispatchFormFrom(d: DispatchDto): DispatchForm {
  const form = dispatchFormFields(d);
  return form.route ? { ...form, route: { ...form.route, forPlaces: routeSignature(form) } } : form;
}

function dispatchFormFields(d: DispatchDto): DispatchForm {
  return {
    deviceId: d.deviceId !== undefined ? String(d.deviceId) : "",
    driverId: d.driverId !== undefined ? String(d.driverId) : "",
    title: d.title ?? "",
    origin: d.origin ?? "",
    destination: d.destination ?? "",
    routeNotes: d.routeNotes ?? "",
    instructions: d.instructions ?? "",
    reportingTime: toInput(d.reportingTime),
    scheduledStart: toInput(d.scheduledStart),
    scheduledEnd: toInput(d.scheduledEnd),
    originPoint: point(d.originLat, d.originLon, d.originPlaceId),
    destinationPoint: point(d.destinationLat, d.destinationLon, d.destinationPlaceId),
    waypoints: (d.waypoints ?? []).filter((w) => w && num(w.lat) && num(w.lon)).map((w) => ({ lat: w.lat, lon: w.lon, ...(w.address ? { address: w.address } : {}), ...(w.placeId ? { placeId: w.placeId } : {}) })),
    route:
      d.routePolyline || num(d.estimatedDistanceM) || num(d.estimatedDurationS)
        ? { polyline: d.routePolyline || null, distanceM: num(d.estimatedDistanceM) ? d.estimatedDistanceM : null, durationS: num(d.estimatedDurationS) ? d.estimatedDurationS : null }
        : null,
    originRadiusM: intText(d.originRadiusM),
    destinationRadiusM: intText(d.destinationRadiusM),
    destinationDwellSeconds: intText(d.destinationDwellSeconds),
    hadWaypoints: (d.waypoints ?? []).length > 0,
  };
}

/** "" or a whole number within [min, max]. */
function intProblem(v: string, min: number, max: number, unit: string): string | null {
  if (!v.trim()) return null;
  return /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max ? null : `Enter a whole number from ${min} to ${max} ${unit}.`;
}

export function validateDispatchForm(form: DispatchForm): Errors<DispatchField> {
  const e: Errors<DispatchField> = {};
  if (!/^\d+$/.test(form.deviceId)) e.deviceId = "Choose a vehicle.";
  if (!/^\d+$/.test(form.driverId)) e.driverId = "Choose a driver.";
  if (!form.title.trim()) e.title = "Title is required.";
  for (const [f, max] of Object.entries(DISPATCH_MAX) as ["title" | "origin" | "destination" | "routeNotes" | "instructions", number][]) {
    if (!e[f] && form[f].trim().length > max) e[f] = `Use ${max} characters or fewer.`;
  }
  const start = istInputToDate(form.scheduledStart);
  const end = istInputToDate(form.scheduledEnd);
  if (!start) e.scheduledStart = "Choose a start time.";
  if (!end) e.scheduledEnd = "Choose an end time.";
  if (start && end && end.getTime() <= start.getTime()) e.scheduledEnd = "The end must be after the start.";
  if (form.reportingTime && !istInputToDate(form.reportingTime)) e.reportingTime = "Enter a valid time.";
  if (!coordOk(form.originPoint)) e.originLat = "Origin coordinates are out of range.";
  if (!coordOk(form.destinationPoint)) e.destinationLat = "Destination coordinates are out of range.";
  const or = intProblem(form.originRadiusM, 20, 5000, "metres");
  if (or) e.originRadiusM = or;
  const dr = intProblem(form.destinationRadiusM, 20, 5000, "metres");
  if (dr) e.destinationRadiusM = dr;
  const dw = intProblem(form.destinationDwellSeconds, 10, 3600, "seconds");
  if (dw) e.destinationDwellSeconds = dw;
  if (form.waypoints.length > DISPATCH_MAX_WAYPOINTS) e.waypoints = `Use ${DISPATCH_MAX_WAYPOINTS} waypoints or fewer.`;
  else if (form.waypoints.some((w) => !num(w.lat) || !num(w.lon) || Math.abs(w.lat) > 90 || Math.abs(w.lon) > 180)) e.waypoints = "Every waypoint needs a selected location.";
  else if (form.waypoints.some((w) => (w.address ?? "").length > 300)) e.waypoints = "Waypoint addresses must be 300 characters or fewer.";
  if (routeIsStale(form)) e.routePolyline = "The places changed after the route was calculated. Recalculate the route or clear it.";
  else if ((form.route?.polyline ?? "").length > ROUTE_POLYLINE_MAX) e.routePolyline = "The calculated route is too long to save; use fewer waypoints.";
  return e;
}

/** Call only after validateDispatchForm returned no errors. Blank optional fields are omitted. */
export function dispatchRequestBody(form: DispatchForm): DispatchRequest {
  const body: DispatchRequest = {
    deviceId: Number(form.deviceId),
    driverId: Number(form.driverId),
    title: form.title.trim(),
    scheduledStart: istInputToDate(form.scheduledStart)!.toISOString(),
    scheduledEnd: istInputToDate(form.scheduledEnd)!.toISOString(),
  };
  for (const f of ["origin", "destination", "routeNotes", "instructions"] as const) if (form[f].trim()) body[f] = form[f].trim();
  const reporting = form.reportingTime ? istInputToDate(form.reportingTime) : null;
  if (reporting) body.reportingTime = reporting.toISOString();
  if (form.originPoint) {
    body.originLat = form.originPoint.lat;
    body.originLon = form.originPoint.lon;
    if (form.originPoint.placeId) body.originPlaceId = form.originPoint.placeId;
  }
  if (form.destinationPoint) {
    body.destinationLat = form.destinationPoint.lat;
    body.destinationLon = form.destinationPoint.lon;
    if (form.destinationPoint.placeId) body.destinationPlaceId = form.destinationPoint.placeId;
  }
  if (form.originRadiusM.trim()) body.originRadiusM = Number(form.originRadiusM);
  if (form.destinationRadiusM.trim()) body.destinationRadiusM = Number(form.destinationRadiusM);
  if (form.destinationDwellSeconds.trim()) body.destinationDwellSeconds = Number(form.destinationDwellSeconds);
  // Sent when there are waypoints, or as [] when an edit removed the saved ones.
  if (form.waypoints.length || form.hadWaypoints)
    body.waypoints = form.waypoints.map((w) => ({ lat: w.lat, lon: w.lon, ...(w.address?.trim() ? { address: w.address.trim() } : {}), ...(w.placeId ? { placeId: w.placeId } : {}) }));
  // Never send a route calculated for other places (validateDispatchForm also refuses it).
  if (form.route && !routeIsStale(form)) {
    if (form.route.polyline) body.routePolyline = form.route.polyline;
    if (num(form.route.distanceM)) body.estimatedDistanceM = Math.round(form.route.distanceM);
    if (num(form.route.durationS)) body.estimatedDurationS = Math.round(form.route.durationS);
  }
  return body;
}

export type LeaveField = "driverId" | "leaveType" | "startDate" | "endDate" | "reason";

export interface LeaveForm {
  /** Fleet form only; the driver app never sends it. */
  driverId: string;
  leaveType: LeaveType | "";
  startDate: string;
  endDate: string;
  reason: string;
}

export const EMPTY_LEAVE_FORM: LeaveForm = { driverId: "", leaveType: "", startDate: "", endDate: "", reason: "" };

export function validateLeaveForm(form: LeaveForm, opts: { requireDriver: boolean }): Errors<LeaveField> {
  const e: Errors<LeaveField> = {};
  if (opts.requireDriver && !/^\d+$/.test(form.driverId)) e.driverId = "Choose a driver.";
  if (!(LEAVE_TYPES as readonly string[]).includes(form.leaveType)) e.leaveType = "Choose a leave type.";
  if (!isIsoDate(form.startDate)) e.startDate = "Choose a start date.";
  if (!isIsoDate(form.endDate)) e.endDate = "Choose an end date.";
  if (!e.startDate && !e.endDate && form.endDate < form.startDate) e.endDate = "The end date can't be before the start date.";
  if (form.reason.trim().length > 500) e.reason = "Use 500 characters or fewer.";
  return e;
}

export function leaveRequestBody(form: LeaveForm, opts: { includeDriver: boolean }): LeaveCreateRequest {
  const body: LeaveCreateRequest = { leaveType: form.leaveType as LeaveType, startDate: form.startDate, endDate: form.endDate };
  if (opts.includeDriver) body.driverId = Number(form.driverId);
  if (form.reason.trim()) body.reason = form.reason.trim();
  return body;
}

/** A relative window around now, as ISO instants. */
export function windowAround(now: Date, pastDays: number, futureDays: number) {
  const DAY = 86_400_000;
  return { from: new Date(now.getTime() - pastDays * DAY).toISOString(), to: new Date(now.getTime() + futureDays * DAY).toISOString() };
}

/** "YYYY-MM-DD" of a date in fleet time (IST). */
export function istDate(d: Date) {
  return dateToIstInput(d).slice(0, 10);
}

/**
 * Readable IST summary of the schedule inputs for the journey workspace, e.g. { start: "Mon 01 Dec, 09:00",
 * end: "Mon 01 Dec, 10:30", length: "1 h 30 min" }. The inputs are fleet-time (IST) wall clock; they are converted with
 * the same istInputToDate as the request body, never shifted by hand. Null when the start isn't a valid time.
 */
export function scheduleSummary(form: Pick<DispatchForm, "scheduledStart" | "scheduledEnd" | "reportingTime">): { start: string; end: string | null; length: string | null; reporting: string | null } | null {
  const start = istInputToDate(form.scheduledStart);
  if (!start) return null;
  const end = istInputToDate(form.scheduledEnd);
  const reporting = form.reportingTime ? istInputToDate(form.reportingTime) : null;
  const label = (d: Date) => `${formatWeekday(d)} ${formatDateTime(d)}`;
  const mins = end ? Math.round((end.getTime() - start.getTime()) / 60_000) : null;
  const length = mins !== null && mins > 0 ? (Math.floor(mins / 60) ? `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}` : `${mins} min`) : null;
  return { start: label(start), end: end ? label(end) : null, length, reporting: reporting ? label(reporting) : null };
}

export type JourneyBlocker = "fields" | "routing" | "stale" | "check" | null;

/**
 * Why Create / Save is not available yet (first reason), or null when it is. Pure: unit-tested. Mirrors the existing
 * flow: a valid draft, no route calculation running, no outdated route, and a conflict check of this exact draft.
 */
export function journeyBlocker(input: { errors: Errors<DispatchField>; routing: boolean; stale: boolean; checkedCurrent: boolean }): JourneyBlocker {
  if (input.stale) return "stale";
  if (Object.keys(input.errors).length) return "fields";
  if (input.routing) return "routing";
  if (!input.checkedCurrent) return "check";
  return null;
}

export type ReadinessKey = "title" | "driver" | "vehicle" | "schedule" | "route" | "other" | "check";

/** One outstanding requirement for Create / Save; `focus` is the input to move to. */
export interface ReadinessItem {
  key: ReadinessKey;
  label: string;
  focus: string | null;
}

/**
 * What still stands between the draft and Create / Save, in form order. Pure: unit-tested. It only re-labels the
 * existing gates — validateDispatchForm() errors, the stale / running route and the conflict check of this draft
 * (journeyBlocker) — so the list is empty exactly when journeyBlocker() returns null. Adds no rule of its own.
 */
export function journeyReadiness(input: { errors: Errors<DispatchField>; routing: boolean; stale: boolean; checkedCurrent: boolean }): ReadinessItem[] {
  const e = input.errors;
  const items: ReadinessItem[] = [];
  if (e.title) items.push({ key: "title", label: e.title.startsWith("Use ") ? "Journey name too long" : "Journey name", focus: "dpf-title" });
  if (input.stale || e.routePolyline) items.push({ key: "route", label: "Recalculate route", focus: null });
  else if (input.routing) items.push({ key: "route", label: "Route calculating…", focus: null });
  if (e.driverId) items.push({ key: "driver", label: "Driver", focus: "dpf-driverId" });
  if (e.deviceId) items.push({ key: "vehicle", label: "Vehicle", focus: "dpf-deviceId" });
  if (e.scheduledStart || e.scheduledEnd) {
    const order = !e.scheduledStart && !!e.scheduledEnd && !e.scheduledEnd.startsWith("Choose");
    items.push({ key: "schedule", label: order ? "End after start" : "Schedule", focus: e.scheduledStart ? "dpf-scheduledStart" : "dpf-scheduledEnd" });
  }
  const covered: DispatchField[] = ["title", "routePolyline", "driverId", "deviceId", "scheduledStart", "scheduledEnd"];
  const rest = (Object.keys(e) as DispatchField[]).filter((f) => !covered.includes(f));
  if (rest.length) items.push({ key: "other", label: `Fix ${rest.length} field${rest.length === 1 ? "" : "s"}`, focus: null });
  if (!items.length && !input.checkedCurrent) items.push({ key: "check", label: "Check conflicts", focus: null });
  return items;
}
