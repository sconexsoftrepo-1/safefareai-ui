import type { SeverityName } from "../utils/severity";

/**
 * Schemas added to the BFF spec after 2026-10-27 (/v3/api-docs, 172 operations, re-downloaded
 * 2026-10-29): dashboard, trips, drivers, dispatch, driver app, workforce, safety, alerts,
 * notifications, search, assistant, geofence events. Same rules as types.ts: field names and
 * optionality follow the spec; response fields are optional because the spec marks none required.
 * Where the spec uses a generic schema name (Row, Check, Hit, Count…) the TS name is qualified
 * and the spec name is noted. Status strings are typed as `string` unless the spec lists an enum.
 */

// ── Dashboard ────────────────────────────────────────────────────────────────

export interface VehicleCounts {
  total?: number;
  online?: number;
  offline?: number;
  neverOnline?: number;
  expired?: number;
  driving?: number;
  idling?: number;
  parked?: number;
}

export interface ActiveTrips {
  tripsInProgress?: number;
  dispatchesInProgress?: number;
  dispatchesToday?: number;
  /** Keys are dispatch status codes (undocumented set). */
  dispatchesTodayByStatus?: Record<string, number>;
  tripsToday?: number;
  distanceTodayKm?: number;
}

export interface SafetySummary {
  from?: string;
  to?: string;
  total?: number;
  open?: number;
  severe?: number;
  ai?: number;
  routine?: number;
  /** Keys are severity integers as strings; the scale is undocumented. */
  bySeverity?: Record<string, number>;
  latestOpen?: AlertRow[];
}

export interface DeviceHealth {
  online?: number;
  offline?: number;
  neverOnline?: number;
  expired?: number;
  staleOver24h?: number;
  lowBattery?: number;
  videoCapable?: number;
  serviceExpiring30Days?: number;
  insuranceDue30Days?: number;
  maintenanceDue30Days?: number;
}

export interface DashboardOperations {
  pendingLeaveRequests?: number;
  pendingSwapRequests?: number;
  driversOnLeaveToday?: number;
  activeDrivers?: number;
  licencesExpiring30Days?: number;
  unreadNotifications?: number;
}

/** `OverviewDto`. */
export interface DashboardOverviewDto {
  generatedAt?: string;
  vehicles?: VehicleCounts;
  trips?: ActiveTrips;
  safety?: SafetySummary;
  health?: DeviceHealth;
  operations?: DashboardOperations;
}

export interface TrendDay {
  day?: string;
  alarms?: number;
  severeAlarms?: number;
  trips?: number;
  distanceKm?: number;
}

export interface StatusSlice {
  status?: string;
  label?: string;
  count?: number;
  percent?: number;
}

export interface TimeWindowQuery {
  from?: string;
  to?: string;
}

/** `VehicleSummaryDto` (GET /devices/{id}/summary). `vehicle`, `state` and `today` are free-form maps. */
export interface VehicleSummaryDto {
  vehicle?: Record<string, unknown>;
  status?: string;
  statusLabel?: string;
  state?: Record<string, unknown>;
  currentDriver?: AssignmentDto;
  vendorDriverName?: string;
  today?: Record<string, unknown>;
  openAlerts?: number;
  recentAlerts?: AlertRow[];
  currentDispatch?: DispatchDto;
}

// ── Trips ────────────────────────────────────────────────────────────────────

export interface TripDto {
  id?: number;
  deviceId?: number;
  deviceName?: string;
  terminalNo?: string;
  driverId?: number;
  driverName?: string;
  startTime?: string;
  endTime?: string;
  inProgress?: boolean;
  startLat?: number;
  startLon?: number;
  endLat?: number;
  endLon?: number;
  distanceKm?: number;
  durationSeconds?: number;
  drivingSeconds?: number;
  idleSeconds?: number;
  maxSpeedKmh?: number;
  avgSpeedKmh?: number;
  stopCount?: number;
  alarmCount?: number;
}

export interface StopDto {
  id?: number;
  stopType?: string;
  startTime?: string;
  endTime?: string;
  lat?: number;
  lon?: number;
  address?: string;
}

export interface TripDetailDto {
  trip?: TripDto;
  stops?: StopDto[];
}

/**
 * Trip route point (GET /trips/{id}/route). The frontend has always read `deviceTime`; the latest contract's colliding
 * `RoutePoint` schema names it `time`, so both are accepted (see normalizeTripRoute).
 */
export interface RoutePointDto {
  deviceTime?: string;
  time?: string;
  lat?: number;
  lon?: number;
  speedKmh?: number;
  directionDeg?: number;
  mileageKm?: number;
}

export interface RouteDto {
  trip?: TripDto;
  points?: RoutePointDto[];
  truncated?: boolean;
  stops?: StopDto[];
  events?: AlertRow[];
}

export interface DaySummary {
  day?: string;
  tripCount?: number;
  distanceKm?: number;
  drivingSeconds?: number;
}

/**
 * `SummaryDto` (GET /trips/summary) in the trip-controller shape. openapi-journey-dispatch.json lists the journey
 * `SummaryDto` for this endpoint because of a springdoc schema-name collision; normalizeTripSummary accepts both.
 */
export interface TripSummaryDto {
  from?: string;
  to?: string;
  tripCount?: number;
  inProgressCount?: number;
  totalDistanceKm?: number;
  totalDurationSeconds?: number;
  totalDrivingSeconds?: number;
  totalIdleSeconds?: number;
  avgDistanceKm?: number;
  avgDurationSeconds?: number;
  maxSpeedKmh?: number;
  alarmCount?: number;
  days?: DaySummary[];
}

export interface TripListQuery {
  from?: string;
  to?: string;
  deviceId?: number;
  driverId?: number;
  pageNumber?: number;
  pageSize?: number;
}

// ── Drivers & assignments ────────────────────────────────────────────────────

export type LicenceStatus = "VALID" | "EXPIRING" | "EXPIRED" | "MISSING";

export interface LicenceDto {
  number?: string;
  licenceClass?: string;
  issuedOn?: string;
  expiresOn?: string;
  status?: LicenceStatus;
  daysToExpiry?: number;
}

export interface AssignmentDto {
  id?: number;
  deviceId?: number;
  deviceName?: string;
  terminalNo?: string;
  driverId?: number;
  driverName?: string;
  assignedFrom?: string;
  assignedTo?: string;
  source?: string;
  active?: boolean;
}

/**
 * V10 "Tenant columns": list operations whose description says "every row also has tenantId and tenantName"
 * (not part of the DTO schemas). Shown to the Safe-Fare Admin in all-tenants mode; never used to route requests.
 */
export interface TenantColumns {
  tenantId?: number;
  tenantName?: string;
}

/** A row of GET /drivers or GET /drivers/licence-expiries: DriverDto plus the documented tenant columns. */
export type DriverRow = DriverDto & TenantColumns;

export interface DriverDto {
  id?: number;
  /**
   * DRIVER-role login linked to this record (null / absent = no login). The backend creates it on
   * POST /drivers when a password is sent. Not proof of the current user's driver identity.
   */
  userId?: number | null;
  name?: string;
  status?: string;
  phone?: string;
  email?: string;
  gender?: string;
  address?: string;
  dateOfBirth?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  hiredOn?: string;
  icCardNo?: string;
  remark?: string;
  /** The login's language, when the server returns it (not in the V10 schema). */
  locale?: string | null;
  /** The login's IANA time zone, when the server returns it (not in the V10 schema). */
  timezone?: string | null;
  licence?: LicenceDto;
  /** Null when the driver has no vehicle. */
  currentAssignment?: AssignmentDto | null;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * POST /drivers, PUT /drivers/{id}. Dates are `YYYY-MM-DD`. PUT replaces the whole record: send every field.
 * `password` / `locale` / `timezone` (driver-login contract, 2026-12): on POST the backend creates the DRIVER
 * login from phone/email + password; on PUT a password changes it (or creates the login when there is none).
 * `userId` is only for relinking an existing user — omitted, the current login association is kept.
 */
export interface DriverRequest {
  /** Required, ≤ 150. */
  name: string;
  userId?: number;
  /** 10–72 characters, at least one letter and one number, not equal to the phone or email. Write-only. */
  password?: string;
  /** Default "en". */
  locale?: string;
  /** IANA zone, default "Asia/Kolkata". */
  timezone?: string;
  licenceNo?: string;
  licenceClass?: string;
  licenceIssuedOn?: string;
  licenceExpiresOn?: string;
  icCardNo?: string;
  phone?: string;
  email?: string;
  /** Pattern `M|F|U`. */
  gender?: "M" | "F" | "U";
  address?: string;
  dateOfBirth?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  hiredOn?: string;
  remark?: string;
  /** Pattern `ACTIVE|INACTIVE`. */
  status?: "ACTIVE" | "INACTIVE";
}

export interface DriverListQuery {
  keyword?: string;
  status?: string;
  pageNumber?: number;
  pageSize?: number;
}

/** `AssignRequest` (POST /drivers/{id}/assignments). */
export interface AssignDriverRequest {
  deviceId: number;
  /** ISO-8601 UTC instant. */
  from?: string;
  /** ISO-8601 UTC instant; null = open-ended. */
  to?: string | null;
  replaceCurrent?: boolean;
}

export interface EndAssignmentRequest {
  at?: string;
}

// ── Vehicle registry (/vehicles; off-spec, docs/contracts/vehicle-api.txt) ──

/** The device fitted in a vehicle (null on the vehicle when none is fitted). */
export interface VehicleDeviceRef {
  id?: number;
  name?: string | null;
  terminalNo?: string | null;
}

export type VehicleStatus = "ACTIVE" | "INACTIVE";

/** A registered vehicle. Optional fields that aren't set come back as null. */
export interface VehicleDto {
  id?: number;
  vehicleNumber?: string;
  vehicleType?: string | null;
  make?: string | null;
  model?: string | null;
  yearOfManufacture?: number | null;
  chassisNumber?: string | null;
  engineNumber?: string | null;
  color?: string | null;
  status?: VehicleStatus | string;
  remarks?: string | null;
  deviceAssigned?: boolean;
  device?: VehicleDeviceRef | null;
  createdAt?: string;
  updatedAt?: string;
}

/** A row of GET /vehicles or GET /vehicles/available: VehicleDto plus the tenant columns. */
export type VehicleRow = VehicleDto & TenantColumns;

/** POST /vehicles and PUT /vehicles/{id} (PUT replaces every field: an omitted optional field is cleared). */
export interface VehicleRequest {
  /** Required, 1–20; stored trimmed and upper-case; unique in the organisation. */
  vehicleNumber: string;
  vehicleType?: string;
  make?: string;
  model?: string;
  /** 1900–2100 and not later than next year. */
  yearOfManufacture?: number;
  chassisNumber?: string;
  engineNumber?: string;
  color?: string;
  /** Default ACTIVE (also when omitted on PUT). */
  status?: VehicleStatus;
  remarks?: string;
}

export interface VehicleListQuery {
  keyword?: string;
  status?: VehicleStatus;
  vehicleType?: string;
  /** true = a device is fitted, false = none. */
  assigned?: boolean;
  pageNumber?: number;
  pageSize?: number;
}

export interface AvailableVehicleQuery {
  keyword?: string;
  pageNumber?: number;
  pageSize?: number;
}

// ── Sensors & passenger counts (off-spec, docs/contracts/passenger-counting-api.txt) ──

export interface SensorTypeDto {
  sensorSubId?: number;
  sensorName?: string;
  description?: string;
}

/** One reading of POST /sensors/readings. */
export interface SensorReadingInput {
  sensorId: string;
  sensorSubId: number;
  deviceId: number;
  /** ISO-8601 with Z or an offset. */
  timestamp: string;
  sensorData: string;
  activeStatus?: boolean;
}

export interface SensorIngestResult {
  received?: number;
  created?: number;
  duplicates?: number;
  stopVisitsUpdated?: number;
  alertsSent?: number;
  passengerAlerts?: number;
  results?: { sensorId?: string; deviceId?: number; timestamp?: string; status?: "CREATED" | "DUPLICATE" | string }[];
}

export interface SensorReadingDto extends TenantColumns {
  sensorId?: string;
  sensorSubId?: number;
  sensorName?: string;
  deviceId?: number;
  timestamp?: string;
  sensorData?: string;
  /** IR: the "count" value; null if not numeric. */
  numericValue?: number | null;
  activeStatus?: boolean;
}

/** Window of the per-bus reads (ISO-8601 UTC; both optional, default last 24 h). */
export interface SensorWindowQuery {
  fromUtc?: string;
  toUtc?: string;
}

export interface SensorReadingsQuery extends SensorWindowQuery {
  sensorSubId?: number;
  pageNumber?: number;
  pageSize?: number;
}

export type ComparisonStatus = "MATCH" | "MISMATCH" | "OVER_CAPACITY" | "OVER_CAPACITY_MISMATCH" | "NO_BMS" | "NO_SENSOR_COUNT";
export type CapacitySource = "VEHICLE" | "DEFAULT";

interface BusWindow {
  deviceId?: number;
  deviceName?: string | null;
  terminalNo?: string | null;
  fromUtc?: string;
  toUtc?: string;
}

/** Counts are null when unknown — never 0. */
export interface StopVisitDto {
  stopId?: number;
  deviceId?: number;
  stopName?: string | null;
  lat?: number | null;
  lon?: number | null;
  stopVisitTime?: string;
  countOfPeople?: number | null;
  tripStartStopId?: number | null;
  bmsStopSequence?: number | null;
  bmsBoarded?: number | null;
  bmsAlighted?: number | null;
  actualCount?: number | null;
  sensorBoarded?: number | null;
  sensorAlighted?: number | null;
  sensorCount?: number | null;
  difference?: number | null;
  busCapacity?: number;
  actualOverCapacity?: boolean;
  sensorOverCapacity?: boolean;
  actualOverCapacityBy?: number;
  sensorOverCapacityBy?: number;
  comparisonStatus?: ComparisonStatus | string;
  notes?: string[];
}

export interface BusStopsDto extends BusWindow {
  countSemantics?: string;
  latestOnboard?: { count?: number; readingTime?: string; sensorId?: string } | null;
  busCapacity?: number;
  capacitySource?: CapacitySource | string;
  visitCount?: number;
  truncated?: boolean;
  stops?: StopVisitDto[];
}

export interface BmsRowDto {
  bmsId?: number;
  tenantId?: number;
  deviceId?: number;
  stopId?: number;
  stopSequence?: number | null;
  stopName?: string | null;
  lat?: number | null;
  lon?: number | null;
  stopVisitTime?: string;
  passengersBoarded?: number | null;
  passengersAlighted?: number | null;
  passengerCount?: number | null;
}

export interface BusBmsDto extends BusWindow {
  rowCount?: number;
  truncated?: boolean;
  rows?: BmsRowDto[];
}

export interface ComparisonStopDto {
  stopId?: number;
  stopName?: string | null;
  lat?: number | null;
  lon?: number | null;
  stopVisitTime?: string;
  tripStartStopId?: number | null;
  bms?: { bmsId?: number; stopSequence?: number | null; boarded?: number | null; alighted?: number | null; passengerCount?: number | null; recordedAt?: string; rows?: number; actualCount?: number | null } | null;
  sensor?: { boarded?: number | null; alighted?: number | null; readings?: number; sensorCount?: number | null; count?: number | null } | null;
  difference?: { count?: number | null; boarded?: number | null; alighted?: number | null } | null;
  status?: ComparisonStatus | string;
  comparisonStatus?: ComparisonStatus | string;
  capacity?: { busCapacity?: number; capacitySource?: string; actualOverCapacity?: boolean; sensorOverCapacity?: boolean; actualOverCapacityBy?: number; sensorOverCapacityBy?: number } | null;
  notes?: string[];
}

export interface ComparisonSummaryDto {
  visits?: number;
  visitsWithBms?: number;
  compared?: number;
  exactMatches?: number;
  mismatches?: number;
  overCapacityStops?: number;
  missingBmsStops?: number;
  missingSensorStops?: number;
  matchRatePct?: number | null;
  meanAbsoluteError?: number | null;
  maxAbsoluteError?: number | null;
  bmsTotalBoarded?: number | null;
  sensorTotalBoarded?: number | null;
  bmsTotalAlighted?: number | null;
  sensorTotalAlighted?: number | null;
}

export interface StopComparisonDto extends BusWindow {
  busCapacity?: number;
  capacitySource?: CapacitySource | string;
  summary?: ComparisonSummaryDto;
  truncated?: boolean;
  stops?: ComparisonStopDto[];
}

export interface PassengerSummaryDto extends BusWindow {
  busCapacity?: number;
  capacitySource?: CapacitySource | string;
  latestActualCount?: number | null;
  latestActualAt?: string | null;
  latestSensorCount?: number | null;
  latestSensorAt?: string | null;
  latestDifference?: number | null;
  latestComparedAt?: string | null;
  actualOverCapacity?: boolean;
  sensorOverCapacity?: boolean;
  actualOverCapacityBy?: number;
  sensorOverCapacityBy?: number;
  totalStops?: number;
  comparedStops?: number;
  matchedStops?: number;
  mismatchedStops?: number;
  overCapacityStops?: number;
  missingBmsStops?: number;
  missingSensorStops?: number;
  matchRatePct?: number | null;
  maximumActualPassengerCount?: number | null;
  maximumSensorPassengerCount?: number | null;
  lastUpdatedAt?: string | null;
  truncated?: boolean;
}

export type AlcoholDetectionStatus = "DETECTED" | "NOT_DETECTED" | "INVALID_READING" | "NO_READING";

/** GET /devices/{id}/sensors/alcohol: the latest active alcohol reading (docs/contracts/alcohol-detection-api.txt). */
export interface AlcoholDetectionDto {
  deviceId?: number;
  sensorId?: string | null;
  sensorName?: string | null;
  sensorData?: string | null;
  /** null for INVALID_READING and NO_READING — never "not detected". */
  alcoholDetected?: boolean | null;
  detectionStatus?: AlcoholDetectionStatus | string;
  timestamp?: string | null;
}

export interface RecalculateResultDto {
  deviceId?: number;
  fromUtc?: string;
  toUtc?: string;
  stopVisitsUpdated?: number;
  passengerAlerts?: number;
}

// ── Safety ───────────────────────────────────────────────────────────────────

/** `ScoreDto`. The scoring formula is the backend's; the UI only displays it. */
export interface ScoreDto {
  id?: number;
  name?: string;
  alarmCount?: number;
  severeCount?: number;
  penaltyPoints?: number;
  distanceKm?: number;
  tripCount?: number;
  score?: number;
  grade?: string;
}

/** `Count`. */
export interface KeyedCount {
  key?: string;
  label?: string;
  count?: number;
}

export interface DayCount {
  day?: string;
  count?: number;
  severe?: number;
}

/** `Ranked`. */
export interface RankedEntity {
  id?: number;
  name?: string;
  count?: number;
  penaltyPoints?: number;
}

/** `Totals`. */
export interface SafetyTotals {
  total?: number;
  open?: number;
  resolved?: number;
  dismissed?: number;
  ai?: number;
  routine?: number;
  severe?: number;
  avgResolutionMinutes?: number;
}

/** `AnalyticsDto`. */
export interface SafetyAnalyticsDto {
  from?: string;
  to?: string;
  totals?: SafetyTotals;
  bySeverity?: KeyedCount[];
  byType?: KeyedCount[];
  byDay?: DayCount[];
  byHour?: KeyedCount[];
  topVehicles?: RankedEntity[];
  topDrivers?: RankedEntity[];
}

export interface DriverScoreDto {
  from?: string;
  to?: string;
  score?: ScoreDto;
  byType?: KeyedCount[];
}

export interface PagedWindowQuery extends TimeWindowQuery {
  pageNumber?: number;
  pageSize?: number;
}

// ── Alerts ───────────────────────────────────────────────────────────────────

export interface AlertRow {
  id?: number;
  vendorAlarmId?: string;
  alarmTime?: string;
  endedAt?: string;
  deviceId?: number;
  deviceName?: string;
  terminalNo?: string;
  alarmTypeId?: number;
  alarmName?: string;
  kind?: string;
  /** 1 critical, 2 moderate, 3 general, 4 notice. Never null on AlertRow. Filters use this number. */
  severity?: number;
  /** Display value (backend build of 2026-12-03); absent on older builds. */
  severityName?: SeverityName | null;
  speedKmh?: number;
  lat?: number;
  lon?: number;
  address?: string;
  durationSeconds?: number;
  mediaStatus?: string;
  /** NEW, ACKNOWLEDGED, IN_PROGRESS, RESOLVED, DISMISSED. */
  handlingStatus?: string;
  handlingOutcome?: string;
  handledBy?: number;
  handledAt?: string;
  driverId?: number;
  driverName?: string;
  assigneeUserId?: number;
  assigneeName?: string;
}

export interface EvidenceRow {
  id?: number;
  mediaType?: string;
  channel?: number;
  url?: string;
  status?: string;
  contentType?: string;
  sizeBytes?: number;
  durationMs?: number;
  storedAt?: string;
  createdAt?: string;
}

export interface ActionRow {
  id?: number;
  /** V10: step number within a high-priority handling procedure. */
  stepNo?: number;
  actionType?: string;
  actorUserId?: number;
  actorName?: string;
  assigneeUserId?: number;
  assigneeName?: string;
  note?: string;
  automatic?: boolean;
  createdAt?: string;
}

export interface AlertDetailDto {
  alert?: AlertRow;
  actions?: ActionRow[];
  evidence?: EvidenceRow[];
}

export interface AlertListQuery {
  from?: string;
  to?: string;
  status?: string[];
  openOnly?: boolean;
  severity?: number[];
  alarmTypeIds?: number[];
  deviceIds?: number[];
  driverId?: number;
  assigneeUserId?: number;
  kind?: string;
  keyword?: string;
  pageNumber?: number;
  pageSize?: number;
}

/** `ResolveRequest.outcome` — the spec's pattern. */
export const RESOLVE_OUTCOMES = ["CONFIRMED_ALARM", "FALSE_POSITIVE", "TEST", "DISPATCH_EMERGENCY", "DISPATCH_TERMINAL", "VOICE_COMMAND"] as const;
export type ResolveOutcome = (typeof RESOLVE_OUTCOMES)[number];

export interface ResolveRequest {
  outcome: ResolveOutcome;
  note?: string;
}

/** `NoteRequest` (acknowledge, dismiss, reopen). */
export interface NoteRequest {
  note?: string;
}

/** `CommentRequest`: note required, 1–1000. */
export interface CommentRequest {
  note: string;
}

/**
 * Body of POST /alerts/{id}/assign. The spec references the shared `AssignRequest` schema
 * ({ deviceId*, from, to, replaceCurrent }) — a driver-assignment shape with no assignee field —
 * so the action is not sent from the UI (see docs/missing-backend-apis.md #32).
 */
export type AlertAssignRequest = AssignDriverRequest;

// ── Notifications ────────────────────────────────────────────────────────────

export interface NotificationDto {
  id?: number;
  type?: string;
  severity?: number | null;
  /** Display value (backend build of 2026-12-03); absent on older builds. */
  severityName?: SeverityName | null;
  title?: string;
  body?: string;
  refType?: string;
  refId?: string;
  createdAt?: string;
  readAt?: string;
  read?: boolean;
  /** Alarm notifications only; "Alert assigned" and other types have none. */
  details?: NotificationDetails | null;
}

export interface NotificationDetails {
  kind?: string;
  alarmId?: number;
  deviceId?: number;
  deviceName?: string;
  terminalNo?: string;
  alarmTypeId?: number;
  alarmName?: string;
  alarmTime?: string;
  /** The vendor's local clock as text, with no time zone: "2026-11-04 09:50:54". */
  vendorAlarmTime?: string;
  /** DISPATCH notifications: e.g. "CONFIRM_ARRIVAL" (sample 08). Informational only — never answers the dispatch. */
  action?: string;
  arrivalDetectedAt?: string;
  options?: string[];
}

export interface NotificationTabDto {
  type?: string;
  unread?: number;
  /** Unread of this tab's type only, all four keys (backend build of 2026-12-03; absent before). */
  unreadBySeverity?: Record<SeverityName, number> | null;
  items?: NotificationDto[];
}

/** GET /notifications/poll (docs/contracts/polling-apis.txt; not in api-docs-v10.json). */
export interface NotificationPollDto {
  unreadTotal?: number;
  /** Every unread notification (all types, incl. SENSOR / DISPATCH); the four values sum to unreadTotal. */
  unreadBySeverity?: Record<SeverityName, number> | null;
  aiEvents?: NotificationTabDto;
  alarm?: NotificationTabDto;
}

export interface NotificationListQuery {
  unreadOnly?: boolean;
  type?: string;
  pageNumber?: number;
  pageSize?: number;
}

// ── Search & assistant ───────────────────────────────────────────────────────

/** `Hit`. GET /search returns `Record<group, Hit[]>`; group keys aren't enumerated in the spec. */
export interface SearchHit {
  type?: string;
  id?: number;
  title?: string;
  subtitle?: string;
  time?: string;
}

export const ASSISTANT_INTENTS = ["LICENCE_EXPIRY", "RISKY_DRIVERS", "DRIVER_AVAILABILITY", "ACTIVE_TRIPS", "OPEN_ALERTS", "DEVICE_HEALTH", "FLEET_STATUS", "OVERVIEW", "HELP"] as const;
export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number];

export interface AssistantPrompt {
  text?: string;
  intent?: AssistantIntent;
}

export interface AskRequest {
  /** Required, ≤ 500. */
  question: string;
}

export interface AnswerDto {
  question?: string;
  intent?: AssistantIntent;
  answer?: string;
  /** Free-form in the spec. */
  data?: unknown;
  suggestions?: string[];
  /** True when the server says the answer is simulated rather than computed. */
  simulated?: boolean;
}

// ── Geofence events ──────────────────────────────────────────────────────────

export interface GeofenceEventDto {
  id?: number;
  geofenceId?: number;
  geofenceName?: string;
  deviceId?: number;
  deviceName?: string;
  terminalNo?: string;
  /** Values undocumented. */
  eventType?: string;
  eventTime?: string;
  lat?: number;
  lon?: number;
  speedKmh?: number;
  durationSec?: number;
}

/** `EventSummary`. */
export interface GeofenceEventSummary {
  from?: string;
  to?: string;
  byType?: Record<string, number>;
}

export interface GeofenceEventQuery extends TimeWindowQuery {
  geofenceId?: number;
  deviceId?: number;
  eventType?: string;
  pageNumber?: number;
  pageSize?: number;
}

// ── Dispatch ─────────────────────────────────────────────────────────────────

/** `Row` (dispatch-controller and driver-app-controller). */
export interface DispatchDto {
  id?: number;
  tenantId?: number;
  deviceId?: number;
  deviceName?: string;
  terminalNo?: string;
  driverId?: number;
  driverName?: string;
  driverUserId?: number;
  title?: string;
  origin?: string;
  destination?: string;
  routeNotes?: string;
  instructions?: string;
  reportingTime?: string;
  scheduledStart?: string;
  scheduledEnd?: string;
  /** Values undocumented. */
  status?: string;
  declineReason?: string;
  cancelReason?: string;
  respondedAt?: string;
  startedAt?: string;
  completedAt?: string;
  createdBy?: number;
  createdAt?: string;
  updatedAt?: string;
  pendingSwapRequestId?: number;
  // ── Journey & dispatch fields (openapi-journey-dispatch.json `Row`); all nullable ──
  originLat?: number | null;
  originLon?: number | null;
  originRadiusM?: number | null;
  destinationLat?: number | null;
  destinationLon?: number | null;
  destinationRadiusM?: number | null;
  /** Start Trip pressed by the driver (start of reporting coverage). */
  driverStartedAt?: string | null;
  /** GPS departure from the origin zone (recorded only; GPS never changes the status). */
  systemStartedAt?: string | null;
  /** Complete Trip pressed by the driver. */
  driverCompletedAt?: string | null;
  /** GPS arrival at the destination zone (recorded only). */
  systemCompletedAt?: string | null;
  startMethod?: StartCompletionMethod | null;
  completionMethod?: StartCompletionMethod | null;
  gpsStatus?: DispatchGpsStatus | null;
  gpsCheckedAt?: string | null;
  shiftId?: number | null;
  originPlaceId?: string | null;
  destinationPlaceId?: string | null;
  waypoints?: Waypoint[] | null;
  routePolyline?: string | null;
  estimatedDistanceM?: number | null;
  estimatedDurationS?: number | null;
  /** Seconds inside the destination zone before an arrival is detected (null = server default). */
  destinationDwellSeconds?: number | null;
  /** null until GPS detects an arrival. */
  arrivalStatus?: ArrivalStatus | null;
  arrivalDetectedAt?: string | null;
  arrivalNotifiedAt?: string | null;
  arrivalRespondedAt?: string | null;
}

/** `DISPATCH_STATUS` (GET /reference/statuses). Terminal: COMPLETED, CANCELLED. */
export const DISPATCH_STATUSES = ["ASSIGNED", "ACCEPTED", "DECLINED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];
/** `ARRIVAL_STATUS`: DETECTED → NOT_YET (driver) → DETECTED (new arrival) … → CONFIRMED (Complete Trip). */
export const ARRIVAL_STATUSES = ["DETECTED", "NOT_YET", "CONFIRMED"] as const;
export type ArrivalStatus = (typeof ARRIVAL_STATUSES)[number];
export const DISPATCH_GPS_STATUSES = ["PENDING", "AT_ORIGIN", "DEPARTED", "ARRIVING", "ARRIVED", "NOT_REACHED", "NO_LOCATION"] as const;
export type DispatchGpsStatus = (typeof DISPATCH_GPS_STATUSES)[number];
export const START_COMPLETION_METHODS = ["MANUAL", "GPS_AUTO"] as const;
export type StartCompletionMethod = (typeof START_COMPLETION_METHODS)[number];

/** `Waypoint` (DispatchRequest.waypoints, at most 25). */
export interface Waypoint {
  lat: number;
  lon: number;
  /** ≤ 300. */
  address?: string | null;
  /** Google Place ID, ≤ 300. */
  placeId?: string | null;
}

export const DISPATCH_MAX_WAYPOINTS = 25;

export interface DispatchRequest {
  deviceId: number;
  driverId: number;
  /** Required, ≤ 150. */
  title: string;
  origin?: string;
  destination?: string;
  routeNotes?: string;
  instructions?: string;
  reportingTime?: string;
  scheduledStart: string;
  scheduledEnd: string;
  /** −90…90. */
  originLat?: number;
  /** −180…180. */
  originLon?: number;
  /** 20…5000 m. */
  originRadiusM?: number;
  destinationLat?: number;
  destinationLon?: number;
  /** 20…5000 m. */
  destinationRadiusM?: number;
  originPlaceId?: string;
  destinationPlaceId?: string;
  /** ≤ 25. */
  waypoints?: Waypoint[];
  /** Encoded polyline of the planned route, ≤ 100 000 characters. */
  routePolyline?: string;
  estimatedDistanceM?: number;
  estimatedDurationS?: number;
  /** 10…3600 s. */
  destinationDwellSeconds?: number;
}

export interface DispatchListQuery extends TimeWindowQuery {
  status?: string[];
  driverId?: number;
  deviceId?: number;
  shiftId?: number;
  pageNumber?: number;
  pageSize?: number;
}

/** `Check`. */
export interface DispatchCheck {
  code?: string;
  passed?: boolean;
  severity?: string;
  message?: string;
  relatedId?: number;
}

/** `CheckResultDto` (POST /dispatches/check). */
export interface DispatchCheckResult {
  ok?: boolean;
  conflicts?: DispatchCheck[];
}

export interface VerificationDto {
  dispatchId?: number;
  status?: string;
  ready?: boolean;
  checks?: DispatchCheck[];
}

export interface ConflictDto {
  dispatchId?: number;
  title?: string;
  driverId?: number;
  driverName?: string;
  deviceId?: number;
  deviceName?: string;
  scheduledStart?: string;
  scheduledEnd?: string;
  conflicts?: DispatchCheck[];
}

/** `SwapRow`. */
export interface SwapRequestDto {
  id?: number;
  dispatchId?: number;
  dispatchTitle?: string;
  scheduledStart?: string;
  scheduledEnd?: string;
  fromDriverId?: number;
  fromDriverName?: string;
  toDriverId?: number;
  toDriverName?: string;
  reason?: string;
  /** Values undocumented. */
  status?: string;
  requestedBy?: number;
  requestedByName?: string;
  decidedBy?: number;
  decidedAt?: string;
  decisionNote?: string;
  createdAt?: string;
}

/** `SwapRequest` body. */
export interface SwapCreateRequest {
  toDriverId?: number;
  reason?: string;
}

/** `DecisionRequest` (swap and leave approve/reject). */
export interface DecisionRequest {
  toDriverId?: number;
  note?: string;
}

/** `ReasonRequest` (dispatch cancel, driver decline). */
export interface ReasonRequest {
  reason?: string;
}

export interface SwapListQuery {
  status?: string;
  driverId?: number;
  pageNumber?: number;
  pageSize?: number;
}

// ── Workforce ────────────────────────────────────────────────────────────────

export interface ShiftDto {
  id?: number;
  driverId?: number;
  driverName?: string;
  deviceId?: number;
  deviceName?: string;
  startedAt?: string;
  endedAt?: string;
  open?: boolean;
  durationSeconds?: number;
  startLat?: number;
  startLon?: number;
  endLat?: number;
  endLon?: number;
  startOdometerKm?: number;
  endOdometerKm?: number;
  distanceKm?: number;
  note?: string;
  /** Dispatches started inside this shift (several per shift). */
  dispatches?: ShiftDispatchDto[] | null;
  /** The dispatch IN_PROGRESS in this shift, if any. */
  activeDispatchId?: number | null;
  /** A vendor (GPS) trip that was already running, e.g. the shift started while the vehicle was moving. */
  activeVendorTrip?: ActiveVendorTripDto | null;
}

/** `ShiftDispatchDto`. */
export interface ShiftDispatchDto {
  id?: number;
  title?: string | null;
  origin?: string | null;
  destination?: string | null;
  status?: "IN_PROGRESS" | "COMPLETED" | null;
  startedAt?: string | null;
  completedAt?: string | null;
  arrivalStatus?: string | null;
}

/** `ActiveVendorTripDto`. */
export interface ActiveVendorTripDto {
  tripId?: number | null;
  startTime?: string | null;
  startedBeforeShift?: boolean | null;
}

export interface ShiftListQuery extends TimeWindowQuery {
  driverId?: number;
  pageNumber?: number;
  pageSize?: number;
}

export const LEAVE_TYPES = ["CASUAL", "SICK", "ANNUAL", "UNPAID", "OTHER"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export interface LeaveDto {
  id?: number;
  driverId?: number;
  driverName?: string;
  leaveType?: string;
  startDate?: string;
  endDate?: string;
  days?: number;
  reason?: string;
  /** Values undocumented. */
  status?: string;
  requestedBy?: number;
  decidedBy?: number;
  decidedByName?: string;
  decidedAt?: string;
  decisionNote?: string;
  createdAt?: string;
  affectedDispatchIds?: number[];
}

/** `LeaveRequest` body. `driverId` is for the fleet endpoint; the driver app omits it. */
export interface LeaveCreateRequest {
  driverId?: number;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string;
}

export interface LeaveListQuery {
  status?: string;
  driverId?: number;
  /** `YYYY-MM-DD`. */
  from?: string;
  to?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface ChecklistItem {
  key?: string;
  label?: string;
  category?: string;
  critical?: boolean;
}

export interface ChecklistItemDto extends ChecklistItem {
  passed?: boolean;
  note?: string;
}

export interface ChecklistDto {
  id?: number;
  driverId?: number;
  driverName?: string;
  deviceId?: number;
  deviceName?: string;
  dispatchId?: number;
  shiftId?: number;
  allPassed?: boolean;
  failedCount?: number;
  criticalFailed?: boolean;
  items?: ChecklistItemDto[];
  note?: string;
  submittedAt?: string;
}

/** `ItemResult`. */
export interface ChecklistItemResult {
  key: string;
  passed: boolean;
  note?: string;
}

export interface ChecklistRequest {
  deviceId?: number;
  dispatchId?: number;
  items: ChecklistItemResult[];
  note?: string;
}

export interface AvailabilityDto {
  driverId?: number;
  name?: string;
  phone?: string;
  /** Values undocumented. */
  status?: string;
  leaveType?: string;
  pendingLeave?: boolean;
  onShift?: boolean;
  dispatchesOnDay?: number;
  scheduledHours?: number;
  upcomingDispatches?: number;
}

export interface AvailabilityOverviewDto {
  date?: string;
  /** Keys are availability status codes (undocumented set). */
  counts?: Record<string, number>;
  drivers?: AvailabilityDto[];
}

// ── Driver app (/driver/*) ───────────────────────────────────────────────────

export interface AssignmentOverviewDto {
  driver?: DriverDto;
  currentVehicle?: AssignmentDto;
  activeTrip?: DispatchDto;
  nextTrip?: DispatchDto;
  today?: DispatchDto[];
  currentShift?: ShiftDto;
}

export interface WorkSummary {
  from?: string;
  to?: string;
  shiftCount?: number;
  totalSeconds?: number;
  totalHours?: number;
  averageSeconds?: number;
  longestSeconds?: number;
}

export interface ShiftHistoryDto {
  summary?: WorkSummary;
  current?: ShiftDto;
  shifts?: ShiftDto[];
}

/** `ContactRequest` (PATCH /driver/me). */
export interface DriverContactRequest {
  phone?: string;
  email?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}

export interface ShiftStartRequest {
  deviceId?: number;
  lat?: number;
  lon?: number;
  odometerKm?: number;
  note?: string;
}

export interface ShiftEndRequest {
  lat?: number;
  lon?: number;
  odometerKm?: number;
  note?: string;
}
