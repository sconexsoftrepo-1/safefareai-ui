import { api, onSessionEnded } from "./client";
import { readSource } from "./fleet-service";
import { getTenantSelection } from "./tenant-context";
import type { DataSourceExtend } from "./types";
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

// ── One request per trip (per tenant) ────────────────────────────────────────

const reports = new Map<string, Promise<TripReportResult>>();
const MAX_CACHED = 20;

if (typeof window !== "undefined") onSessionEnded(() => reports.clear());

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

/** For tests. */
export function clearTripReportCache() {
  reports.clear();
}
