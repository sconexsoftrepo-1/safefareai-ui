import type { AlertRow, RouteDto, RoutePointDto, StopDto, TripDto, TripSummaryDto } from "./types-operations";

/**
 * Response adapters for GET /trips/{id}/route and GET /trips/summary. Pure: unit-tested.
 *
 * openapi-journey-dispatch.json documents both endpoints with the journey `RouteDto` / `SummaryDto` because springdoc
 * merged same-named backend classes (the trip `RoutePointDto` and `DaySummary` schemas vanished from the file). The
 * deployed trip endpoints have so far returned the trip shapes, which the Trip History screen relies on. These
 * adapters keep that shape and also read the documented one, mapping only fields with the same meaning:
 *   route   — points[].time ⇄ points[].deviceTime; `trip`, `stops`, `events` kept when present.
 *   summary — coverageStart/coverageEnd → from/to, distanceKm → totalDistanceKm, drivingSeconds → totalDrivingSeconds.
 * Nothing else is derived; fields the response doesn't carry stay undefined ("—" on screen).
 */

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
const list = <T>(v: unknown): T[] | undefined => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as T[]) : undefined);

export function normalizeTripRoute(raw: unknown): RouteDto {
  const r = obj(raw);
  if (!r) return {};
  const points = list<Record<string, unknown>>(r.points)?.map(
    (p): RoutePointDto => ({
      deviceTime: str(p.deviceTime) ?? str(p.time),
      time: str(p.time) ?? str(p.deviceTime),
      lat: num(p.lat),
      lon: num(p.lon),
      speedKmh: num(p.speedKmh),
      directionDeg: num(p.directionDeg),
      mileageKm: num(p.mileageKm),
    })
  );
  return {
    trip: (obj(r.trip) as TripDto | null) ?? undefined,
    points,
    truncated: typeof r.truncated === "boolean" ? r.truncated : undefined,
    stops: list<StopDto>(r.stops),
    events: list<AlertRow>(r.events),
  };
}

export function normalizeTripSummary(raw: unknown): TripSummaryDto {
  const r = obj(raw);
  if (!r) return {};
  const tripShape = ["tripCount", "totalDistanceKm", "totalDrivingSeconds", "days", "from"].some((k) => k in r);
  if (tripShape) return r as TripSummaryDto;
  // Documented (journey-named) shape: only same-meaning fields are carried over.
  return {
    from: str(r.coverageStart),
    to: str(r.coverageEnd),
    totalDistanceKm: num(r.distanceKm),
    totalDrivingSeconds: num(r.drivingSeconds),
  };
}
