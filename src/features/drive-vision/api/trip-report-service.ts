import { api, onSessionEnded } from "./client";
import { readSource } from "./fleet-service";
import { getTenantSelection } from "./tenant-context";
import type { DataSourceExtend } from "./types";
import type { MasterTripListQuery, MasterTripReportDto, MasterTripReportQuery, MasterTripRow } from "./types-journey";
import type { TripListDto, TripListQuery, TripReportDto, TripReportQuery } from "./types-trip-report";

/**
 * Trip reports (report.read): GET /api/v1/reports/trips and GET /api/v1/reports/trips/{tripId}.
 *
 * Requests go through the shared client, so they carry the session's bearer token (with its refresh logic) and,
 * for the Safe-Fare Admin, the selected tenant as the X-Tenant-Id header (api/tenant-scope.ts). No `tenantId` query
 * parameter is ever added. Array parameters repeat the key (the client's convention).
 */

export interface TripListResult {
  data: TripListDto;
  /** Matching trips: `data.total`, else the envelope's `total`, else the rows on this page. */
  total: number;
  source: DataSourceExtend | null;
  /** The envelope's `msg` (e.g. why the vendor returned nothing). */
  message: string | null;
}

export interface TripReportResult {
  data: TripReportDto;
  source: DataSourceExtend | null;
}

export const TRIP_LIST_MAX_PAGE_SIZE = 100;

/** The full report as the brief specifies: route (up to 1000 points) and evidence included; other options at their spec defaults. */
export const FULL_TRIP_REPORT: Required<Pick<TripReportQuery, "includeRoute" | "maxRoutePoints" | "includeEvidence">> = {
  includeRoute: true,
  maxRoutePoints: 1000,
  includeEvidence: true,
};

const inRange = (v: number | undefined, min: number, max: number) => v === undefined || (Number.isFinite(v) && v >= min && v <= max);

/** Spec limits for GET /reports/trips/{tripId}; returns a message for the first violation, or null. */
export function validateTripReportQuery(q: TripReportQuery): string | null {
  if (!inRange(q.maxRoutePoints, 2, 5000) || (q.maxRoutePoints !== undefined && !Number.isInteger(q.maxRoutePoints))) return "maxRoutePoints must be a whole number from 2 to 5000.";
  if (!inRange(q.speedLimitKmh, 1, 300)) return "speedLimitKmh must be from 1 to 300.";
  if (!inRange(q.idleLitresPerHour, 0, 20)) return "idleLitresPerHour must be from 0 to 20.";
  return null;
}

/** Spec limits for GET /reports/trips; returns a message for the first violation, or null. */
export function validateTripListQuery(q: TripListQuery): string | null {
  if (q.pageNumber !== undefined && (!Number.isInteger(q.pageNumber) || q.pageNumber < 1)) return "pageNumber must be 1 or more.";
  if (q.pageSize !== undefined && (!Number.isInteger(q.pageSize) || q.pageSize < 1 || q.pageSize > TRIP_LIST_MAX_PAGE_SIZE)) return `pageSize must be from 1 to ${TRIP_LIST_MAX_PAGE_SIZE}.`;
  if (q.maxSeverity !== undefined && (!Number.isInteger(q.maxSeverity) || q.maxSeverity < 1 || q.maxSeverity > 4)) return "maxSeverity must be from 1 to 4.";
  if (!inRange(q.minDistanceKm, 0, Number.MAX_VALUE) || !inRange(q.maxDistanceKm, 0, Number.MAX_VALUE)) return "Distances must be 0 or more.";
  if (q.minDistanceKm !== undefined && q.maxDistanceKm !== undefined && q.minDistanceKm > q.maxDistanceKm) return "Minimum distance must not exceed maximum distance.";
  if (!inRange(q.idleLitresPerHour, 0, 20)) return "idleLitresPerHour must be from 0 to 20.";
  return null;
}

function assertValid(message: string | null) {
  if (message) throw new RangeError(message);
}

export interface MasterTripListResult {
  rows: MasterTripRow[];
  /** The envelope's `total` (all matching records), else the rows on this page. */
  total: number;
  source: DataSourceExtend | null;
}

export interface MasterTripReportResult {
  data: MasterTripReportDto;
  source: DataSourceExtend | null;
}

/** Same defaults as the single-trip report (and the endpoint's own defaults for route and evidence). */
export const FULL_MASTER_TRIP_REPORT: Required<Pick<MasterTripReportQuery, "includeRoute" | "maxRoutePoints" | "includeEvidence">> = { ...FULL_TRIP_REPORT };

/** Spec limits for GET /reports/master-trips; returns a message for the first violation, or null. */
export function validateMasterTripListQuery(q: MasterTripListQuery): string | null {
  if (q.pageNumber !== undefined && (!Number.isInteger(q.pageNumber) || q.pageNumber < 1)) return "pageNumber must be 1 or more.";
  if (q.pageSize !== undefined && (!Number.isInteger(q.pageSize) || q.pageSize < 1 || q.pageSize > TRIP_LIST_MAX_PAGE_SIZE)) return `pageSize must be from 1 to ${TRIP_LIST_MAX_PAGE_SIZE}.`;
  return null;
}

export const tripReportService = {
  /** GET /api/v1/reports/trips → ApiResponseTripListDto. */
  async listTrips(query: TripListQuery, signal?: AbortSignal): Promise<TripListResult> {
    assertValid(validateTripListQuery(query));
    const res = await api.get<TripListDto>("/reports/trips", { query: { ...query }, signal });
    const data = res.data ?? {};
    const total = typeof data.total === "number" ? data.total : typeof res.total === "number" ? res.total : (data.trips ?? []).length;
    return { data, total, source: readSource(res.extend), message: typeof res.msg === "string" && res.msg.trim() ? res.msg.trim() : null };
  },

  /** GET /api/v1/reports/trips/{tripId} → ApiResponseTripReportDto. */
  async tripReport(tripId: number, query: TripReportQuery = FULL_TRIP_REPORT, signal?: AbortSignal): Promise<TripReportResult> {
    if (!Number.isSafeInteger(tripId) || tripId < 1) throw new RangeError("tripId must be a positive whole number.");
    assertValid(validateTripReportQuery(query));
    const res = await api.get<TripReportDto>(`/reports/trips/${tripId}`, { query: { ...query }, signal });
    return { data: res.data ?? {}, source: readSource(res.extend) };
  },
};

export const masterTripReportService = {
  /**
   * GET /api/v1/reports/master-trips → ApiResponseListMasterTripRow (report.read). One row per dispatch ("master
   * trip"); `from`/`to` filter the window [from, to).
   */
  async list(query: MasterTripListQuery, signal?: AbortSignal): Promise<MasterTripListResult> {
    assertValid(validateMasterTripListQuery(query));
    const res = await api.get<MasterTripRow[]>("/reports/master-trips", { query: { ...query }, signal });
    const rows = Array.isArray(res.data) ? res.data.filter((r) => r && typeof r === "object") : [];
    return { rows, total: typeof res.total === "number" ? res.total : rows.length, source: readSource(res.extend) };
  },

  /**
   * GET /api/v1/reports/master-trips/{masterTripId} → ApiResponseMasterTripReportDto (report.read). Covers GPS
   * departure → GPS arrival (with the backend's driver-time fallbacks), unlike the journey detail, which covers the
   * driver's Start Trip → Complete Trip window.
   */
  async report(masterTripId: number, query: MasterTripReportQuery = FULL_MASTER_TRIP_REPORT, signal?: AbortSignal): Promise<MasterTripReportResult> {
    if (!Number.isSafeInteger(masterTripId) || masterTripId < 1) throw new RangeError("masterTripId must be a positive whole number.");
    assertValid(validateTripReportQuery(query));
    const res = await api.get<MasterTripReportDto>(`/reports/master-trips/${masterTripId}`, { query: { ...query }, signal });
    return { data: res.data ?? {}, source: readSource(res.extend) };
  },
};

// ── One request per trip (per tenant) ────────────────────────────────────────

const reports = new Map<string, Promise<TripReportResult>>();
const MAX_CACHED = 20;

const masterReports = new Map<string, Promise<MasterTripReportResult>>();

if (typeof window !== "undefined")
  onSessionEnded(() => {
    reports.clear();
    masterReports.clear();
  });

/**
 * The full report for a trip, fetched at most once at a time: concurrent View / Download clicks share one request,
 * and a loaded report is reused. Keyed by the selected tenant too, so a tenant switch never reuses another tenant's
 * report. A failed request is forgotten so Retry asks again.
 */
export function loadTripReport(tripId: number): Promise<TripReportResult> {
  const key = `${getTenantSelection()?.tenantId ?? "own"}:${tripId}`;
  const cached = reports.get(key);
  if (cached) return cached;
  const request = tripReportService.tripReport(tripId, FULL_TRIP_REPORT);
  reports.set(key, request);
  request.catch(() => {
    if (reports.get(key) === request) reports.delete(key);
  });
  while (reports.size > MAX_CACHED) reports.delete(reports.keys().next().value!);
  return request;
}

/** The full master trip report, shared by concurrent View / Download clicks (same rules as loadTripReport). */
export function loadMasterTripReport(masterTripId: number): Promise<MasterTripReportResult> {
  const key = `${getTenantSelection()?.tenantId ?? "own"}:${masterTripId}`;
  const cached = masterReports.get(key);
  if (cached) return cached;
  const request = masterTripReportService.report(masterTripId, FULL_MASTER_TRIP_REPORT);
  masterReports.set(key, request);
  request.catch(() => {
    if (masterReports.get(key) === request) masterReports.delete(key);
  });
  while (masterReports.size > MAX_CACHED) masterReports.delete(masterReports.keys().next().value!);
  return request;
}

/** For tests. */
export function clearTripReportCache() {
  reports.clear();
  masterReports.clear();
}
