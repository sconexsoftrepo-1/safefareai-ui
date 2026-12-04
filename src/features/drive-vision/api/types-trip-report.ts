import type { SeverityName } from "../utils/severity";

/**
 * Trip report contract — GET /api/v1/reports/trips (operationId `trips`) and GET /api/v1/reports/trips/{tripId}
 * (operationId `trip`), both `report.read`. Field names and types are copied from the Swagger spec saved as
 * docs/openapi/api-docs-2026-11-17.json (fetched 2026-11-17). Every field is optional: the spec marks none required,
 * so the UI and PDF treat absent and null alike ("—"), never as zero.
 *
 * Nested schema names that clash with existing app types (AlertRow, GeofenceEventDto, DriverDto, …) are prefixed
 * `TripReport…` here; the shapes are the spec's.
 */

type Maybe<T> = T | null;

// ── GET /reports/trips ───────────────────────────────────────────────────────

/** Query for GET /reports/trips. `status` and `sort` are untyped strings in the spec (no values documented), so the UI never sends them. */
export interface TripListQuery {
  from?: string;
  to?: string;
  driverId?: number;
  deviceIds?: number[];
  vehicleId?: number;
  groupId?: number;
  status?: string;
  minDistanceKm?: number;
  maxDistanceKm?: number;
  hasAlerts?: boolean;
  /** 1–4. */
  maxSeverity?: number;
  alarmTypeIds?: number[];
  keyword?: string;
  sort?: string;
  /** Default 0.8, 0–20. */
  idleLitresPerHour?: number;
  /** Default 1, min 1. */
  pageNumber?: number;
  /** Default 20, 1–100. */
  pageSize?: number;
}

export interface TripPlace {
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  label?: Maybe<string>;
}

export interface TripFilter {
  from?: Maybe<string>;
  to?: Maybe<string>;
  driverId?: Maybe<number>;
  deviceIds?: Maybe<number[]>;
  vehicleId?: Maybe<number>;
  groupId?: Maybe<number>;
  status?: Maybe<string>;
  minDistanceKm?: Maybe<number>;
  maxDistanceKm?: Maybe<number>;
  hasAlerts?: Maybe<boolean>;
  maxSeverity?: Maybe<number>;
  alarmTypeIds?: Maybe<number[]>;
  keyword?: Maybe<string>;
  sort?: Maybe<string>;
  pageNumber?: Maybe<number>;
  pageSize?: Maybe<number>;
}

export interface TripTotals {
  tripCount?: Maybe<number>;
  completedTrips?: Maybe<number>;
  inProgressTrips?: Maybe<number>;
  driverCount?: Maybe<number>;
  vehicleCount?: Maybe<number>;
  totalDistanceKm?: Maybe<number>;
  totalDurationSeconds?: Maybe<number>;
  drivingSeconds?: Maybe<number>;
  idleSeconds?: Maybe<number>;
  idlePercent?: Maybe<number>;
  avgDistanceKm?: Maybe<number>;
  avgDurationSeconds?: Maybe<number>;
  maxSpeedKmh?: Maybe<number>;
  alertCount?: Maybe<number>;
  alarmCount?: Maybe<number>;
  platformAlertCount?: Maybe<number>;
  severeCount?: Maybe<number>;
  openCount?: Maybe<number>;
  geofenceEventCount?: Maybe<number>;
  tripsWithAlerts?: Maybe<number>;
  estimatedIdleFuelLitres?: Maybe<number>;
  safetyScore?: Maybe<number>;
  grade?: Maybe<string>;
}

export interface TripRow {
  tripId?: Maybe<number>;
  deviceId?: Maybe<number>;
  deviceName?: Maybe<string>;
  terminalNo?: Maybe<string>;
  vehicleId?: Maybe<number>;
  vehicleNumber?: Maybe<string>;
  groupId?: Maybe<number>;
  groupName?: Maybe<string>;
  driverId?: Maybe<number>;
  driverName?: Maybe<string>;
  driverPhone?: Maybe<string>;
  driverAttribution?: Maybe<string>;
  startTime?: Maybe<string>;
  endTime?: Maybe<string>;
  inProgress?: Maybe<boolean>;
  durationSeconds?: Maybe<number>;
  drivingSeconds?: Maybe<number>;
  idleSeconds?: Maybe<number>;
  idlePercent?: Maybe<number>;
  from?: Maybe<TripPlace>;
  to?: Maybe<TripPlace>;
  distanceKm?: Maybe<number>;
  odometerStartKm?: Maybe<number>;
  odometerEndKm?: Maybe<number>;
  odometerDistanceKm?: Maybe<number>;
  maxSpeedKmh?: Maybe<number>;
  avgSpeedKmh?: Maybe<number>;
  stopCount?: Maybe<number>;
  alertCount?: Maybe<number>;
  alarmCount?: Maybe<number>;
  platformAlertCount?: Maybe<number>;
  severeCount?: Maybe<number>;
  openCount?: Maybe<number>;
  geofenceEventCount?: Maybe<number>;
  penaltyPoints?: Maybe<number>;
  safetyScore?: Maybe<number>;
  grade?: Maybe<string>;
  estimatedIdleFuelLitres?: Maybe<number>;
  dispatchId?: Maybe<number>;
  dispatchTitle?: Maybe<string>;
}

export interface TripListDto {
  generatedAt?: Maybe<string>;
  from?: Maybe<string>;
  to?: Maybe<string>;
  filter?: Maybe<TripFilter>;
  totals?: Maybe<TripTotals>;
  pageNumber?: Maybe<number>;
  pageSize?: Maybe<number>;
  total?: Maybe<number>;
  trips?: Maybe<TripRow[]>;
}

// ── GET /reports/trips/{tripId} ──────────────────────────────────────────────

/** Query for GET /reports/trips/{tripId}. Spec defaults: includeRoute true, maxRoutePoints 1000 (2–5000), speedLimitKmh 80 (1–300), idleLitresPerHour 0.8 (0–20), includeEvidence true. */
export interface TripReportQuery {
  includeRoute?: boolean;
  maxRoutePoints?: number;
  speedLimitKmh?: number;
  idleLitresPerHour?: number;
  includeEvidence?: boolean;
}

export interface TripReportOptions {
  maxRoutePoints?: Maybe<number>;
  speedLimitKmh?: Maybe<number>;
  idleLitresPerHour?: Maybe<number>;
  includeRoute?: Maybe<boolean>;
  includeEvidence?: Maybe<boolean>;
}

export interface TripInfo {
  tripId?: Maybe<number>;
  startTime?: Maybe<string>;
  endTime?: Maybe<string>;
  inProgress?: Maybe<boolean>;
  status?: Maybe<string>;
  durationSeconds?: Maybe<number>;
  drivingSeconds?: Maybe<number>;
  idleSeconds?: Maybe<number>;
  idlePercent?: Maybe<number>;
  stopCount?: Maybe<number>;
  parkingCount?: Maybe<number>;
  idlingCount?: Maybe<number>;
  parkingSeconds?: Maybe<number>;
  idlingStopSeconds?: Maybe<number>;
  createdAt?: Maybe<string>;
}

/** Also carries `simNumber` and `plateColor`; the report never shows the SIM number. */
export interface TripReportVehicle {
  deviceId?: Maybe<number>;
  deviceName?: Maybe<string>;
  terminalNo?: Maybe<string>;
  simNumber?: Maybe<string>;
  plateColor?: Maybe<string>;
  groupId?: Maybe<number>;
  groupName?: Maybe<string>;
  deviceModel?: Maybe<string>;
  cameraCount?: Maybe<number>;
  vehicleId?: Maybe<number>;
  vehicleNumber?: Maybe<string>;
  vehicleType?: Maybe<string>;
  make?: Maybe<string>;
  model?: Maybe<string>;
  yearOfManufacture?: Maybe<number>;
  color?: Maybe<string>;
  passengerCapacity?: Maybe<number>;
  insuranceDueAt?: Maybe<string>;
  maintenanceDueAt?: Maybe<string>;
  serviceExpiresAt?: Maybe<string>;
}

export interface TripReportLicence {
  number?: Maybe<string>;
  licenceClass?: Maybe<string>;
  issuedOn?: Maybe<string>;
  expiresOn?: Maybe<string>;
  status?: Maybe<"VALID" | "EXPIRING" | "EXPIRED" | "MISSING">;
  daysToExpiry?: Maybe<number>;
}

export interface TripReportAssignment {
  id?: Maybe<number>;
  deviceId?: Maybe<number>;
  deviceName?: Maybe<string>;
  terminalNo?: Maybe<string>;
  driverId?: Maybe<number>;
  driverName?: Maybe<string>;
  assignedFrom?: Maybe<string>;
  assignedTo?: Maybe<string>;
  source?: Maybe<string>;
  active?: Maybe<boolean>;
}

/** DriverDto as embedded in the trip report. Personal fields (address, date of birth, emergency contact, IC card) are never shown. */
export interface TripReportDriverProfile {
  id?: Maybe<number>;
  userId?: Maybe<number>;
  name?: Maybe<string>;
  status?: Maybe<"ACTIVE" | "INACTIVE">;
  phone?: Maybe<string>;
  email?: Maybe<string>;
  gender?: Maybe<string>;
  address?: Maybe<string>;
  dateOfBirth?: Maybe<string>;
  emergencyContactName?: Maybe<string>;
  emergencyContactPhone?: Maybe<string>;
  hiredOn?: Maybe<string>;
  icCardNo?: Maybe<string>;
  remark?: Maybe<string>;
  licence?: Maybe<TripReportLicence>;
  currentAssignment?: Maybe<TripReportAssignment>;
  createdAt?: Maybe<string>;
  updatedAt?: Maybe<string>;
}

/** Driver as recorded by the GPS vendor. `drivingLicense` and `card` are not shown in the report. */
export interface TripReportVendorDriver {
  name?: Maybe<string>;
  phone?: Maybe<string>;
  drivingLicense?: Maybe<string>;
  card?: Maybe<string>;
}

export interface TripReportShift {
  id?: Maybe<number>;
  startedAt?: Maybe<string>;
  endedAt?: Maybe<string>;
  startOdometerKm?: Maybe<number>;
  endOdometerKm?: Maybe<number>;
  note?: Maybe<string>;
}

export interface TripReportDriver {
  driverId?: Maybe<number>;
  name?: Maybe<string>;
  attribution?: Maybe<string>;
  profile?: Maybe<TripReportDriverProfile>;
  vendorDriver?: Maybe<TripReportVendorDriver>;
  shift?: Maybe<TripReportShift>;
}

export interface TripDispatch {
  id?: Maybe<number>;
  title?: Maybe<string>;
  origin?: Maybe<string>;
  destination?: Maybe<string>;
  status?: Maybe<string>;
  scheduledStart?: Maybe<string>;
  scheduledEnd?: Maybe<string>;
  startedAt?: Maybe<string>;
  completedAt?: Maybe<string>;
  startDelaySeconds?: Maybe<number>;
}

export interface TripReportStop {
  id?: Maybe<number>;
  stopType?: Maybe<string>;
  startTime?: Maybe<string>;
  endTime?: Maybe<string>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  address?: Maybe<string>;
}

export interface TripReportBounds {
  minLat?: Maybe<number>;
  minLon?: Maybe<number>;
  maxLat?: Maybe<number>;
  maxLon?: Maybe<number>;
}

export interface TripRoutePoint {
  time?: Maybe<string>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  speedKmh?: Maybe<number>;
  directionDeg?: Maybe<number>;
  mileageKm?: Maybe<number>;
  /** Integer code; meaning not documented in the spec. */
  runState?: Maybe<number>;
}

export interface TripLocations {
  start?: Maybe<TripPlace>;
  end?: Maybe<TripPlace>;
  stops?: Maybe<TripReportStop[]>;
  pointCount?: Maybe<number>;
  returnedPoints?: Maybe<number>;
  pointsTruncated?: Maybe<boolean>;
  bounds?: Maybe<TripReportBounds>;
  route?: Maybe<TripRoutePoint[]>;
}

export interface TripVendorMileage {
  periodStart?: Maybe<string>;
  periodEnd?: Maybe<string>;
  distanceKm?: Maybe<number>;
  startMileageKm?: Maybe<number>;
  endMileageKm?: Maybe<number>;
}

export interface TripMileage {
  recordedDistanceKm?: Maybe<number>;
  odometerStartKm?: Maybe<number>;
  odometerEndKm?: Maybe<number>;
  odometerDistanceKm?: Maybe<number>;
  gpsDistanceKm?: Maybe<number>;
  currentOdometerKm?: Maybe<number>;
  estimatedIdleFuelLitres?: Maybe<number>;
  kmPerDrivingHour?: Maybe<number>;
  vendorDaily?: Maybe<TripVendorMileage[]>;
}

export interface TripOverspeed {
  start?: Maybe<string>;
  end?: Maybe<string>;
  durationSeconds?: Maybe<number>;
  maxSpeedKmh?: Maybe<number>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
}

export interface TripSpeedBand {
  band?: Maybe<string>;
  seconds?: Maybe<number>;
  percent?: Maybe<number>;
}

export interface TripSpeed {
  maxSpeedKmh?: Maybe<number>;
  avgSpeedKmh?: Maybe<number>;
  avgMovingSpeedKmh?: Maybe<number>;
  speedLimitKmh?: Maybe<number>;
  overspeedCount?: Maybe<number>;
  overspeedSeconds?: Maybe<number>;
  overspeeds?: Maybe<TripOverspeed[]>;
  bands?: Maybe<TripSpeedBand[]>;
}

export interface TripSafety {
  safetyEvents?: Maybe<number>;
  severe?: Maybe<number>;
  penaltyPoints?: Maybe<number>;
  eventsPer100Km?: Maybe<number>;
  score?: Maybe<number>;
  grade?: Maybe<string>;
  rating?: Maybe<string>;
}

export interface TripCount {
  key?: Maybe<string>;
  label?: Maybe<string>;
  count?: Maybe<number>;
}

export interface TripReportAlertRow {
  id?: Maybe<number>;
  vendorAlarmId?: Maybe<string>;
  alarmTime?: Maybe<string>;
  endedAt?: Maybe<string>;
  deviceId?: Maybe<number>;
  deviceName?: Maybe<string>;
  terminalNo?: Maybe<string>;
  alarmTypeId?: Maybe<number>;
  alarmName?: Maybe<string>;
  kind?: Maybe<string>;
  severity?: Maybe<number>;
  /** Display value (backend build of 2026-12-03); absent on older builds. */
  severityName?: Maybe<SeverityName>;
  speedKmh?: Maybe<number>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  address?: Maybe<string>;
  durationSeconds?: Maybe<number>;
  mediaStatus?: Maybe<string>;
  handlingStatus?: Maybe<"NEW" | "ACKNOWLEDGED" | "IN_PROGRESS" | "RESOLVED" | "DISMISSED">;
  handlingOutcome?: Maybe<string>;
  handledBy?: Maybe<number>;
  handledAt?: Maybe<string>;
  driverId?: Maybe<number>;
  driverName?: Maybe<string>;
  assigneeUserId?: Maybe<number>;
  assigneeName?: Maybe<string>;
}

export interface TripEvidenceRow {
  id?: Maybe<number>;
  mediaType?: Maybe<string>;
  channel?: Maybe<number>;
  url?: Maybe<string>;
  status?: Maybe<string>;
  contentType?: Maybe<string>;
  sizeBytes?: Maybe<number>;
  durationMs?: Maybe<number>;
  storedAt?: Maybe<string>;
  createdAt?: Maybe<string>;
}

export interface TripAlertItem {
  alert?: Maybe<TripReportAlertRow>;
  evidence?: Maybe<TripEvidenceRow[]>;
}

/** Shared by `alerts`, `alarms` and `platformAlerts`. */
export interface TripAlertSection {
  total?: Maybe<number>;
  open?: Maybe<number>;
  resolved?: Maybe<number>;
  dismissed?: Maybe<number>;
  falsePositives?: Maybe<number>;
  severe?: Maybe<number>;
  bySeverity?: Maybe<TripCount[]>;
  byType?: Maybe<TripCount[]>;
  truncated?: Maybe<boolean>;
  items?: Maybe<TripAlertItem[]>;
}

export interface TripReportGeofenceEvent {
  id?: Maybe<number>;
  geofenceId?: Maybe<number>;
  geofenceName?: Maybe<string>;
  deviceId?: Maybe<number>;
  deviceName?: Maybe<string>;
  terminalNo?: Maybe<string>;
  eventType?: Maybe<string>;
  eventTime?: Maybe<string>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  speedKmh?: Maybe<number>;
  durationSec?: Maybe<number>;
}

export interface TripGeofences {
  total?: Maybe<number>;
  /** Event type → count. */
  byType?: Maybe<Record<string, number>>;
  truncated?: Maybe<boolean>;
  events?: Maybe<TripReportGeofenceEvent[]>;
}

export interface TripStopVisit {
  stopId?: Maybe<number>;
  stopName?: Maybe<string>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  visitTime?: Maybe<string>;
  sensorCount?: Maybe<number>;
  boarded?: Maybe<number>;
  alighted?: Maybe<number>;
  actualCount?: Maybe<number>;
}

export interface TripPassengerAlert {
  id?: Maybe<number>;
  alertType?: Maybe<string>;
  stopName?: Maybe<string>;
  stopVisitTime?: Maybe<string>;
  busCapacity?: Maybe<number>;
  actualCount?: Maybe<number>;
  sensorCount?: Maybe<number>;
  difference?: Maybe<number>;
  overCapacityBy?: Maybe<number>;
}

export interface TripPassengers {
  busCapacity?: Maybe<number>;
  stopVisits?: Maybe<number>;
  maxOnboard?: Maybe<number>;
  totalBoarded?: Maybe<number>;
  totalAlighted?: Maybe<number>;
  visits?: Maybe<TripStopVisit[]>;
  alerts?: Maybe<TripPassengerAlert[]>;
}

export interface TripAlcoholCheck {
  sensorId?: Maybe<string>;
  time?: Maybe<string>;
  rawValue?: Maybe<string>;
  status?: Maybe<"DETECTED" | "NOT_DETECTED" | "INVALID_READING" | "NO_READING">;
}

/** `items` is a plain string in the spec (no structure documented). */
export interface TripChecklist {
  id?: Maybe<number>;
  driverId?: Maybe<number>;
  submittedAt?: Maybe<string>;
  allPassed?: Maybe<boolean>;
  failedCount?: Maybe<number>;
  note?: Maybe<string>;
  items?: Maybe<string>;
}

/** Metadata only. `filePath` is internal storage and is never shown; `previewUrl` may or may not be reachable. */
export interface TripMediaItem {
  id?: Maybe<number>;
  channel?: Maybe<number>;
  mediaType?: Maybe<string>;
  triggerType?: Maybe<number>;
  capturedAt?: Maybe<string>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  startTime?: Maybe<string>;
  endTime?: Maybe<string>;
  filePath?: Maybe<string>;
  previewUrl?: Maybe<string>;
}

export interface TripVideoFile {
  id?: Maybe<number>;
  channel?: Maybe<number>;
  beginTime?: Maybe<string>;
  endTime?: Maybe<string>;
  dataType?: Maybe<number>;
  streamType?: Maybe<number>;
  fileSizeMb?: Maybe<number>;
}

export interface TripTimelineEvent {
  time?: Maybe<string>;
  type?: Maybe<string>;
  title?: Maybe<string>;
  detail?: Maybe<string>;
  severity?: Maybe<number>;
  lat?: Maybe<number>;
  lon?: Maybe<number>;
  refId?: Maybe<number>;
}

export interface TripReportDto {
  generatedAt?: Maybe<string>;
  options?: Maybe<TripReportOptions>;
  trip?: Maybe<TripInfo>;
  vehicle?: Maybe<TripReportVehicle>;
  driver?: Maybe<TripReportDriver>;
  dispatch?: Maybe<TripDispatch>;
  locations?: Maybe<TripLocations>;
  mileage?: Maybe<TripMileage>;
  speed?: Maybe<TripSpeed>;
  safety?: Maybe<TripSafety>;
  alerts?: Maybe<TripAlertSection>;
  alarms?: Maybe<TripAlertSection>;
  platformAlerts?: Maybe<TripAlertSection>;
  geofences?: Maybe<TripGeofences>;
  passengers?: Maybe<TripPassengers>;
  alcoholChecks?: Maybe<TripAlcoholCheck[]>;
  checklist?: Maybe<TripChecklist>;
  media?: Maybe<TripMediaItem[]>;
  videoFiles?: Maybe<TripVideoFile[]>;
  timeline?: Maybe<TripTimelineEvent[]>;
}
