import type { AssignmentOverviewDto, DispatchDto, JourneyDto, NotificationDto, SegmentRow, ShiftDto, StopCategory, StopDecisionRequest, StopRow, Waypoint } from "@/features/drive-vision/api/types";
import { STOP_CATEGORIES } from "@/features/drive-vision/api/types";
import { isoInstant } from "@/features/drive-vision/utils/time";
import { formatNumber } from "@/features/drive-vision/utils/format";
import { decodePolyline, validCoord, type PlannerPoint } from "../map/route-planner";
import type { Tone } from "../shared/status-badge";

/**
 * Journey & dispatch workflow rules (openapi-journey-dispatch.json + GET /reference/statuses). Pure: unit-tested.
 * The backend decides every transition; these rules only decide what the UI offers and how it explains a refusal.
 * GPS never starts or completes a dispatch, and the frontend never detects arrivals itself.
 */

const up = (v: unknown) => (typeof v === "string" ? v.trim().toUpperCase() : "");
const has = (v: unknown) => (typeof v === "string" ? v.trim() !== "" : typeof v === "number" && Number.isFinite(v));

// ── Driver workflow ──────────────────────────────────────────────────────────

export type DriverDispatchStep = "accept" | "decline" | "start" | "complete" | "not-yet" | "swap";

export interface WorkflowContext {
  /** The driver has an open shift (GET /driver/shifts/current or assignment.currentShift). */
  shiftOpen: boolean;
  /** Id of the driver's dispatch that is IN_PROGRESS, if any. */
  inProgressId: number | null;
}

export const START_NEEDS_SHIFT = "Start your shift before starting a trip";
export const ONE_IN_PROGRESS = "Complete the trip in progress before starting another";

/** The dispatch IN_PROGRESS for the driver, from the assignment overview and the shift (whichever reports it). */
export function inProgressDispatchId(overview: AssignmentOverviewDto | null | undefined, shift?: ShiftDto | null): number | null {
  const active = overview?.activeTrip;
  if (active && typeof active.id === "number" && up(active.status) === "IN_PROGRESS") return active.id;
  const fromShift = shift?.activeDispatchId ?? overview?.currentShift?.activeDispatchId;
  return typeof fromShift === "number" ? fromShift : null;
}

export function shiftIsOpen(shift: ShiftDto | null | undefined): boolean {
  return !!shift && shift.open !== false && !has(shift.endedAt) && shift.id !== undefined;
}

/**
 * Which driver steps to offer for a dispatch, by the documented status transitions: `null` = offered (the server still
 * decides), a string = not offered, and why. Dispatches without a status fall back to "offer nothing".
 */
export function driverStepState(d: DispatchDto, ctx: WorkflowContext): Record<DriverDispatchStep, string | null> {
  const status = up(d.status);
  const all = (why: string) => ({ accept: why, decline: why, start: why, complete: why, "not-yet": why, swap: why });
  if (d.id === undefined) return all("This trip has no id from the server");
  if (status === "COMPLETED") return all("This trip is completed");
  if (status === "CANCELLED") return all("This trip was cancelled");
  if (status === "DECLINED") return all("You declined this trip");
  if (!status) return all("The server didn't report this trip's status");
  const swapPending = has(d.pendingSwapRequestId) ? "A swap request for this trip is already pending" : null;
  if (status === "IN_PROGRESS") {
    return {
      accept: "This trip has already started",
      decline: "This trip has already started",
      start: "This trip has already started",
      complete: null,
      "not-yet": up(d.arrivalStatus) === "DETECTED" ? null : "No arrival is waiting for an answer",
      swap: "A trip in progress can't be swapped",
    };
  }
  const startBlock = status !== "ACCEPTED" ? "Accept the trip before starting it" : !ctx.shiftOpen ? START_NEEDS_SHIFT : ctx.inProgressId !== null && ctx.inProgressId !== d.id ? ONE_IN_PROGRESS : null;
  return {
    accept: status === "ASSIGNED" ? null : "You already accepted this trip",
    decline: null,
    start: startBlock,
    complete: "Start the trip before completing it",
    "not-yet": "No arrival is waiting for an answer",
    swap: swapPending,
  };
}

/** The arrival dialog appears only for an IN_PROGRESS dispatch whose backend arrivalStatus is DETECTED. */
export function showsArrivalPrompt(d: Pick<DispatchDto, "status" | "arrivalStatus"> | null | undefined): boolean {
  return !!d && up(d.status) === "IN_PROGRESS" && up(d.arrivalStatus) === "DETECTED";
}

/**
 * Identifies one detected arrival. A dismissed dialog stays closed for the same key; a new detection (after Not Yet,
 * the backend waits for departure and re-entry) carries a new arrivalDetectedAt and so a new key.
 */
export function arrivalPromptKey(d: Pick<DispatchDto, "id" | "arrivalDetectedAt">): string {
  return `${d.id ?? "?"}:${d.arrivalDetectedAt ?? ""}`;
}

/** Why the shift can't be ended now (a dispatch IN_PROGRESS), or null. The backend answers 409 as well. */
export function endShiftBlock(shift: ShiftDto | null | undefined, inProgressId: number | null): string | null {
  const inShift = (shift?.dispatches ?? []).find((x) => up(x?.status) === "IN_PROGRESS");
  const id = inProgressId ?? (typeof shift?.activeDispatchId === "number" ? shift.activeDispatchId : null) ?? inShift?.id ?? null;
  return id !== null ? `Complete trip #${id} before ending the shift` : null;
}

/** Unread DISPATCH notifications about one dispatch (refType DISPATCH, refId = id). */
export function dispatchNotificationsFor(list: readonly NotificationDto[] | null | undefined, dispatchId: number | null): NotificationDto[] {
  if (dispatchId === null) return [];
  return (list ?? []).filter((n) => n && up(n.type) === "DISPATCH" && String(n.refId ?? "") === String(dispatchId) && /^dispatch(es)?$/i.test(n.refType ?? "DISPATCH"));
}

/** A stable signature of a notification list: changes when an unread notification appears or disappears. */
export function notificationSignature(list: readonly NotificationDto[] | null | undefined): string {
  return (list ?? [])
    .map((n) => n?.id)
    .filter((id): id is number => typeof id === "number")
    .sort((a, b) => a - b)
    .join(",");
}

// ── Labels and tones ─────────────────────────────────────────────────────────

export const humanizeCode = (v: unknown, fallback = "—") => (typeof v === "string" && v.trim() ? v.trim().replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : fallback);

export function dispatchStatusTone(status: unknown): Tone {
  switch (up(status)) {
    case "COMPLETED":
      return "success";
    case "ACCEPTED":
      return "brand";
    case "ASSIGNED":
      return "warning";
    case "IN_PROGRESS":
      return "info";
    case "DECLINED":
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

export function arrivalTone(status: unknown): Tone {
  switch (up(status)) {
    case "DETECTED":
      return "warning";
    case "NOT_YET":
      return "info";
    case "CONFIRMED":
      return "success";
    default:
      return "neutral";
  }
}

export function gpsTone(status: unknown): Tone {
  switch (up(status)) {
    case "ARRIVED":
      return "success";
    case "DEPARTED":
    case "ARRIVING":
    case "AT_ORIGIN":
      return "info";
    case "NOT_REACHED":
      return "serious";
    case "NO_LOCATION":
      return "neutral";
    default:
      return "neutral";
  }
}

export function segmentTone(status: unknown): Tone {
  switch (up(status)) {
    case "LINKED":
      return "success";
    case "PARTIAL":
      return "info";
    case "REVIEW":
      return "warning";
    case "REJECTED":
      return "danger";
    default:
      return "neutral";
  }
}

export function stopTone(status: unknown): Tone {
  switch (up(status)) {
    case "CONFIRMED":
      return "success";
    case "DETECTED":
      return "warning";
    case "REJECTED":
      return "danger";
    default:
      return "neutral";
  }
}

// ── Distances (never invented) ───────────────────────────────────────────────

const km = (v: number) => `${formatNumber(Math.round(v * 100) / 100)} km`;

/**
 * A segment's counted distance. null is shown as not counted — never replaced by the vendor trip's own distance.
 * REVIEW segments don't count until resolved.
 */
export function segmentDistanceText(s: Pick<SegmentRow, "countedDistanceKm" | "status">): string {
  if (up(s.status) === "REVIEW") return typeof s.countedDistanceKm === "number" ? `${km(s.countedDistanceKm)} · not counted until resolved` : "Not counted until resolved";
  if (up(s.status) === "REJECTED") return "Not counted (rejected)";
  return typeof s.countedDistanceKm === "number" && Number.isFinite(s.countedDistanceKm) ? km(s.countedDistanceKm) : "Not available";
}

/** The journey distance as the backend reports it, flagged "Distance incomplete" when `distanceComplete` is false. */
export function journeyDistanceText(summary: JourneyDto["summary"]): { value: string; incomplete: boolean } {
  const incomplete = summary?.distanceComplete === false;
  const d = summary?.distanceKm;
  const value = typeof d === "number" && Number.isFinite(d) ? km(d) : "—";
  return { value, incomplete };
}

// ── Stop classification ──────────────────────────────────────────────────────

export interface StopDecisionForm {
  status: "CONFIRMED" | "REJECTED" | "";
  category: StopCategory | "";
  note: string;
}

export const STOP_CATEGORY_LABEL: Record<StopCategory, string> = { FOOD: "Food", FUEL: "Fuel", REST: "Rest", OTHER: "Other" };

/** OBSOLETE stops (late trip data removed the interval) are read-only; the answer is kept for the record. */
export function stopReadOnlyReason(stop: Pick<StopRow, "id" | "status">): string | null {
  if (typeof stop.id !== "number") return "This stop has no id from the server";
  if (up(stop.status) === "OBSOLETE") return "This stop is obsolete: later trip data removed it. Its answer is kept for the record.";
  return null;
}

export function stopDecisionProblem(form: StopDecisionForm): string | null {
  if (form.status !== "CONFIRMED" && form.status !== "REJECTED") return "Choose Confirm or Reject.";
  if (form.status === "CONFIRMED" && !(STOP_CATEGORIES as readonly string[]).includes(form.category)) return "Choose a category to confirm the stop.";
  if (form.note.trim().length > 500) return "Use 500 characters or fewer.";
  return null;
}

/** Call only when stopDecisionProblem returned null. REJECTED never carries a category. */
export function stopDecisionBody(form: StopDecisionForm): StopDecisionRequest {
  const body: StopDecisionRequest = form.status === "CONFIRMED" ? { status: "CONFIRMED", category: form.category as StopCategory } : { status: "REJECTED" };
  if (form.note.trim()) body.note = form.note.trim();
  return body;
}

// ── Map geometry ─────────────────────────────────────────────────────────────

export interface JourneyGeometry {
  planned: PlannerPoint[];
  actual: PlannerPoint[];
  origin: PlannerPoint | null;
  destination: PlannerPoint | null;
  waypoints: (PlannerPoint & { title: string })[];
  stops: (PlannerPoint & { title: string; id: string })[];
  alerts: (PlannerPoint & { title: string })[];
  skippedPoints: number;
}

const at = (lat: unknown, lon: unknown): PlannerPoint | null => (validCoord(lat, lon) ? { lat: lat as number, lon: lon as number } : null);

/** What the journey map draws. Points without usable coordinates are skipped and counted, never guessed. */
export function journeyGeometry(j: JourneyDto | null | undefined): JourneyGeometry {
  const d = j?.dispatch;
  const raw = j?.route?.points ?? [];
  const valid = raw.map((p, i) => ({ p, i, t: isoInstant(p?.time) })).filter((x) => x.p && validCoord(x.p.lat, x.p.lon));
  if (valid.length && valid.every((x) => x.t !== null)) valid.sort((a, b) => (a.t as number) - (b.t as number) || a.i - b.i);
  const plannedWps: Waypoint[] = (j?.route?.plannedWaypoints?.length ? j.route.plannedWaypoints : d?.waypoints) ?? [];
  return {
    planned: decodePolyline(j?.route?.plannedPolyline ?? d?.routePolyline).filter((p) => validCoord(p.lat, p.lon)),
    actual: valid.map((x) => ({ lat: x.p.lat as number, lon: x.p.lon as number })),
    origin: at(d?.originLat, d?.originLon),
    destination: at(d?.destinationLat, d?.destinationLon),
    waypoints: plannedWps.flatMap((w, i) => {
      const p = at(w?.lat, w?.lon);
      return p ? [{ ...p, title: w.address?.trim() || `Waypoint ${i + 1}` }] : [];
    }),
    stops: (j?.stops ?? []).flatMap((s, i) => {
      const p = at(s?.lat, s?.lon);
      return p ? [{ ...p, id: String(s.id ?? i), title: `${s.kind === "TRACKING_GAP" ? "Tracking gap" : "Stop"} · ${humanizeCode(s.status)}${s.category ? ` · ${STOP_CATEGORY_LABEL[s.category] ?? s.category}` : ""}` }] : [];
    }),
    alerts: (j?.alerts ?? []).flatMap((a) => {
      const p = at(a?.lat, a?.lon);
      return p ? [{ ...p, title: a.alarmName ?? "Alert" }] : [];
    }),
    skippedPoints: raw.length - valid.length,
  };
}

// ── Timeline ─────────────────────────────────────────────────────────────────

export interface TimelineEntry {
  key: string;
  time: string;
  ms: number;
  title: string;
  detail: string | null;
  source: "driver" | "gps" | "segment" | "stop" | "alert" | "system";
}

/** The journey's events in time order, from timestamps the backend returned (none are derived). */
export function journeyTimeline(j: JourneyDto | null | undefined): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const push = (key: string, time: string | null | undefined, title: string, source: TimelineEntry["source"], detail: string | null = null) => {
    const ms = isoInstant(time);
    if (ms !== null) out.push({ key, time: time as string, ms, title, detail, source });
  };
  const d = j?.dispatch;
  if (d) {
    push("accepted", d.respondedAt, up(d.status) === "DECLINED" ? "Driver declined" : "Driver responded", "driver");
    push("driver-start", d.driverStartedAt, "Start Trip pressed", "driver");
    push("gps-start", d.systemStartedAt, "GPS departure from origin", "gps");
    push("arrival-detected", d.arrivalDetectedAt, "Arrival detected by GPS", "gps");
    push("arrival-notified", d.arrivalNotifiedAt, "Driver notified of arrival", "system");
    push("arrival-answered", d.arrivalRespondedAt, up(d.arrivalStatus) === "NOT_YET" ? "Driver answered: Not yet" : "Driver answered arrival", "driver");
    push("gps-end", d.systemCompletedAt, "GPS arrival at destination", "gps");
    push("driver-complete", d.driverCompletedAt, "Complete Trip pressed", "driver");
  }
  for (const s of j?.tripSegments ?? []) push(`seg-${s.id}`, s.coverageStart ?? s.tripStartTime, `Vendor trip ${s.tripId ?? "?"} · ${humanizeCode(s.status)}`, "segment", s.partial ? "Partial segment" : null);
  for (const s of j?.stops ?? []) push(`stop-${s.id}`, s.startTime, s.kind === "TRACKING_GAP" ? "Tracking gap" : "Stop", "stop", humanizeCode(s.status));
  for (const a of j?.alerts ?? []) push(`alert-${a.id}`, a.alarmTime, a.alarmName ?? "Alert", "alert", a.kind ? humanizeCode(a.kind) : null);
  return out.sort((a, b) => a.ms - b.ms);
}
