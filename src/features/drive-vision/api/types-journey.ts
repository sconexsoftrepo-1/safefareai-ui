import type { AlertRow, ArrivalStatus, DispatchDto, ShiftDto, Waypoint } from "./types-operations";
import type { TripReportDto } from "./types-trip-report";

/**
 * Journey & Dispatch contract (docs/openapi/openapi-journey-dispatch.json).
 *
 * Schema-name collisions in that file: springdoc merged same-named Java classes, so `RouteDto`, `SummaryDto`,
 * `RoutePoint` and `Totals` each describe ONE of the backend's classes. Here the journey shapes get their own names
 * (JourneyRouteDto, JourneySummaryDto, JourneyRoutePoint) and the trip-controller shapes keep theirs in
 * types-operations.ts. `MasterTripReportDto.totals` follows the backend's master-trip sample (docs/openapi/samples/40),
 * not the colliding alert `Totals` schema. Every field is optional/nullable: nothing is assumed to be present.
 */

// ── Stops ────────────────────────────────────────────────────────────────────

export const STOP_STATUSES = ["DETECTED", "CONFIRMED", "REJECTED", "OBSOLETE"] as const;
export type StopStatus = (typeof STOP_STATUSES)[number];
export const STOP_CATEGORIES = ["FOOD", "FUEL", "REST", "OTHER"] as const;
export type StopCategory = (typeof STOP_CATEGORIES)[number];
export type StopKind = "STOP" | "TRACKING_GAP";

/** `StopRow`. */
export interface StopRow {
  id?: number;
  dispatchId?: number | null;
  deviceId?: number | null;
  prevTripId?: number | null;
  nextTripId?: number | null;
  startTime?: string | null;
  endTime?: string | null;
  durationSeconds?: number | null;
  lat?: number | null;
  lon?: number | null;
  locationSource?: "GPS" | "TRIP_END" | null;
  kind?: StopKind | null;
  status?: StopStatus | null;
  category?: StopCategory | null;
  positionCount?: number | null;
  maxGapSeconds?: number | null;
  engineOffSeconds?: number | null;
  driftM?: number | null;
  note?: string | null;
  classifiedBy?: number | null;
  classifiedAt?: string | null;
}

/** `StopDecisionRequest`: category is required for CONFIRMED and not sent for REJECTED. */
export interface StopDecisionRequest {
  status: "CONFIRMED" | "REJECTED";
  category?: StopCategory;
  /** ≤ 500. */
  note?: string;
}

// ── Vendor trip segments ─────────────────────────────────────────────────────

export const SEGMENT_STATUSES = ["LINKED", "PARTIAL", "REVIEW", "REJECTED"] as const;
export type SegmentStatus = (typeof SEGMENT_STATUSES)[number];
export type SegmentMatchType = "TIME_OVERLAP" | "ACTIVE_AT_START";

/** `SegmentRow` (journey tripSegments[] and the review queue). */
export interface SegmentRow {
  id?: number;
  dispatchId?: number | null;
  dispatchTitle?: string | null;
  driverName?: string | null;
  tripId?: number | null;
  deviceId?: number | null;
  status?: SegmentStatus | null;
  matchType?: SegmentMatchType | null;
  partial?: boolean | null;
  /** Original vendor trip times. */
  tripStartTime?: string | null;
  tripEndTime?: string | null;
  /** The part of the vendor trip counted for this dispatch. */
  coverageStart?: string | null;
  coverageEnd?: string | null;
  /** null = not counted / not known. Never replaced by tripDistanceKm. */
  countedDistanceKm?: number | null;
  countedSeconds?: number | null;
  distanceIsolated?: boolean | null;
  tripDistanceKm?: number | null;
  reviewReason?: string | null;
  resolvedBy?: number | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type SegmentDecision = "ACCEPT" | "REJECT";

/** `SegmentDecisionRequest`. */
export interface SegmentDecisionRequest {
  decision: SegmentDecision;
  /** ≤ 500. */
  note?: string;
}

// ── Journey ──────────────────────────────────────────────────────────────────

/** Journey `RoutePoint`. */
export interface JourneyRoutePoint {
  time?: string | null;
  lat?: number | null;
  lon?: number | null;
  speedKmh?: number | null;
}

/** Journey `RouteDto`: actual GPS points inside the Start Trip → Complete Trip window plus the planned route. */
export interface JourneyRouteDto {
  from?: string | null;
  to?: string | null;
  storedPointCount?: number | null;
  truncated?: boolean | null;
  points?: JourneyRoutePoint[] | null;
  plannedPolyline?: string | null;
  plannedWaypoints?: Waypoint[] | null;
}

/** Journey `SummaryDto`. */
export interface JourneySummaryDto {
  coverageStart?: string | null;
  coverageEnd?: string | null;
  coverageSeconds?: number | null;
  distanceKm?: number | null;
  /** false: a segment is partial or under review, so `distanceKm` is not the whole journey. */
  distanceComplete?: boolean | null;
  drivingSeconds?: number | null;
  tripSegmentCount?: number | null;
  partialSegmentCount?: number | null;
  reviewSegmentCount?: number | null;
  stopCount?: number | null;
  stopSeconds?: number | null;
  unconfirmedStopCount?: number | null;
  stopsByCategory?: Partial<Record<StopCategory, number>> | null;
  trackingGapCount?: number | null;
  trackingGapSeconds?: number | null;
  alertCount?: number | null;
  arrivalStatus?: ArrivalStatus | string | null;
  arrivalDetectedAt?: string | null;
  plannedDistanceM?: number | null;
  plannedDurationS?: number | null;
}

/** `JourneyDto` (GET /dispatches/{id}/journey, GET /driver/dispatches/{id}/journey, POST …/journey/reconcile). */
export interface JourneyDto {
  dispatch?: DispatchDto | null;
  shift?: ShiftDto | null;
  tripSegments?: SegmentRow[] | null;
  stops?: StopRow[] | null;
  route?: JourneyRouteDto | null;
  alerts?: AlertRow[] | null;
  summary?: JourneySummaryDto | null;
}

// ── Master trip reports ──────────────────────────────────────────────────────

export interface MasterTripListQuery {
  from?: string;
  to?: string;
  driverId?: number;
  deviceId?: number;
  status?: string;
  startMethod?: string;
  completionMethod?: string;
  pageNumber?: number;
  pageSize?: number;
}

/** `MasterTripRow` (GET /reports/master-trips). */
export interface MasterTripRow {
  masterTripId?: number;
  title?: string | null;
  status?: string | null;
  gpsStatus?: string | null;
  deviceId?: number | null;
  deviceName?: string | null;
  driverId?: number | null;
  driverName?: string | null;
  origin?: string | null;
  destination?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  driverStartedAt?: string | null;
  systemStartedAt?: string | null;
  startMethod?: string | null;
  startedAt?: string | null;
  driverCompletedAt?: string | null;
  systemCompletedAt?: string | null;
  completionMethod?: string | null;
  completedAt?: string | null;
  gpsTripCount?: number | null;
}

export interface MasterTripReportQuery {
  includeRoute?: boolean;
  maxRoutePoints?: number;
  speedLimitKmh?: number;
  idleLitresPerHour?: number;
  includeEvidence?: boolean;
}

/** `PlannedPlace`. */
export interface PlannedPlace {
  label?: string | null;
  lat?: number | null;
  lon?: number | null;
  radiusM?: number | null;
}

/** `MasterTripInfo`. */
export interface MasterTripInfo {
  masterTripId?: number | null;
  dispatchId?: number | null;
  title?: string | null;
  status?: string | null;
  gpsStatus?: string | null;
  gpsCheckedAt?: string | null;
  gpsAutomation?: boolean | null;
  started?: boolean | null;
  inProgress?: boolean | null;
  origin?: PlannedPlace | null;
  destination?: PlannedPlace | null;
  routeNotes?: string | null;
}

/** `JourneyTimes`: the report window is GPS departure → GPS arrival with the backend's driver-time fallbacks. */
export interface JourneyTimes {
  reportingTime?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  driverStartedAt?: string | null;
  systemStartedAt?: string | null;
  startMethod?: string | null;
  startedAt?: string | null;
  driverCompletedAt?: string | null;
  systemCompletedAt?: string | null;
  completionMethod?: string | null;
  completedAt?: string | null;
  windowStart?: string | null;
  windowStartSource?: string | null;
  windowEnd?: string | null;
  windowEndSource?: string | null;
  startDelaySeconds?: number | null;
  endDelaySeconds?: number | null;
}

/** `totals` of the master trip report, as returned by the backend (sample 40). */
export interface MasterTripTotals {
  distanceKm?: number | null;
  odometerStartKm?: number | null;
  odometerEndKm?: number | null;
  odometerDistanceKm?: number | null;
  durationSeconds?: number | null;
  drivingSeconds?: number | null;
  idleSeconds?: number | null;
  gapSeconds?: number | null;
  idlePercent?: number | null;
  maxSpeedKmh?: number | null;
  avgSpeedKmh?: number | null;
  avgMovingSpeedKmh?: number | null;
  pointCount?: number | null;
  pointsTruncated?: boolean | null;
  gpsTripCount?: number | null;
  gapCount?: number | null;
  estimatedIdleFuelLitres?: number | null;
}

/** `GpsTripRef`. */
export interface GpsTripRef {
  tripId?: number | null;
  startTime?: string | null;
  endTime?: string | null;
  inProgress?: boolean | null;
  overlapStart?: string | null;
  overlapEnd?: string | null;
  coverage?: string | null;
  distanceKm?: number | null;
  drivingSeconds?: number | null;
  idleSeconds?: number | null;
  maxSpeedKmh?: number | null;
  driverId?: number | null;
  driverName?: string | null;
  linkedDispatchId?: number | null;
}

/** `Gap` (tracking gap). */
export interface TrackingGap {
  from?: string | null;
  to?: string | null;
  seconds?: number | null;
  lat?: number | null;
  lon?: number | null;
}

/**
 * `MasterTripReportDto`. The vehicle … timeline sections share their shapes with the single-trip report
 * (TripReportDto), so the existing report renderer and PDF generator are reused for them.
 */
export interface MasterTripReportDto extends Omit<TripReportDto, "trip" | "dispatch"> {
  masterTrip?: MasterTripInfo | null;
  times?: JourneyTimes | null;
  totals?: MasterTripTotals | null;
  gpsTrips?: GpsTripRef[] | null;
  gaps?: TrackingGap[] | null;
}
