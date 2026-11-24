import type { TripReportDto, TripRoutePoint } from "@/features/drive-vision/api/types-trip-report";

/**
 * Route map for the trip report PDF, drawn by the Google Maps Static API from the report's own GPS points.
 * Pure (apart from `fetchStaticMapImage`): unit-tested.
 *
 * - Geometry: `locations.route` points with valid coordinates, in chronological order (sorted by time when every
 *   point has a valid time; otherwise the server's order). Never a Directions route, never an invented point, and
 *   never a straight start→end line standing in for missing GPS data: fewer than 2 valid points → no map.
 * - The path is sent as an encoded polyline. If the URL would exceed the Static Maps limit, the displayed line is
 *   simplified (Douglas–Peucker, start and end always kept) and the report says so. The API data is not changed.
 * - Markers: green S (start), red E (destination), purple P (stops with real coordinates), coral 1–9 / A–Z
 *   (incidents with real coordinates, numbered like the event list).
 */

export type StaticMapType = "roadmap" | "satellite" | "hybrid";
export interface LatLng {
  lat: number;
  lon: number;
}
export interface IncidentMarker extends LatLng {
  /** Static Maps label: 1–9 then A–Z; null once those run out (drawn as a small unlabeled marker). */
  label: string | null;
  title: string;
}

export interface RouteMapPlan {
  /** Valid points in chronological order (what the trip recorded). */
  points: LatLng[];
  /** Points actually drawn (equal to `points` unless simplified). */
  plotted: LatLng[];
  encodedPath: string;
  simplified: boolean;
  start: LatLng;
  end: LatLng;
  stops: LatLng[];
  incidents: IncidentMarker[];
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  meta: { recordedPoints: number | null; returnedPoints: number | null; validPoints: number; invalidPoints: number; plottedPoints: number; truncated: boolean | null; simplified: boolean };
}

export const STATIC_MAPS_ENDPOINT = "https://maps.googleapis.com/maps/api/staticmap";
/** Google's documented maximum URL length for the Static Maps API. */
export const STATIC_MAPS_MAX_URL = 16_384;
/** Room kept for the key and parameters not counted in the budget. */
const URL_SAFETY_MARGIN = 600;
export const STATIC_MAP_SIZE = { width: 640, height: 360, scale: 2 } as const;
export const MAP_COLORS = { route: "0x1E5AA8", start: "green", end: "red", stop: "purple", incident: "0xF56645" } as const;

const LABELS = [..."123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

export const isValidCoord = (lat: unknown, lon: unknown): boolean =>
  typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

/** Valid route points in chronological order, plus how many were dropped for bad coordinates. */
export function orderedRoutePoints(route: TripRoutePoint[] | null | undefined): { points: LatLng[]; invalid: number } {
  const raw = Array.isArray(route) ? route : [];
  const valid = raw.map((p, i) => ({ p, i, t: typeof p?.time === "string" ? Date.parse(p.time) : NaN })).filter((x) => x.p && isValidCoord(x.p.lat, x.p.lon));
  if (valid.length && valid.every((x) => !Number.isNaN(x.t))) valid.sort((a, b) => a.t - b.t || a.i - b.i);
  return { points: valid.map((x) => ({ lat: x.p.lat as number, lon: x.p.lon as number })), invalid: raw.length - valid.length };
}

/** Google's encoded polyline algorithm (precision 1e5). */
export function encodePolyline(points: LatLng[]): string {
  let out = "";
  let prevLat = 0;
  let prevLon = 0;
  const enc = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = "";
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    return s + String.fromCharCode(n + 63);
  };
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5);
    const lon = Math.round(p.lon * 1e5);
    out += enc(lat - prevLat) + enc(lon - prevLon);
    prevLat = lat;
    prevLon = lon;
  }
  return out;
}

/** Decoder (tests and verification). */
export function decodePolyline(s: string): LatLng[] {
  const pts: LatLng[] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    pts.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return pts;
}

/** Douglas–Peucker in degrees; first and last points always kept; returns a subset of the input (no new points). */
export function simplifyPath(points: LatLng[], tolerance: number): LatLng[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = points[a];
    const B = points[b];
    const dx = B.lon - A.lon;
    const dy = B.lat - A.lat;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let worstD = 0;
    for (let i = a + 1; i < b; i++) {
      const P = points[i];
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.lon - A.lon) * dx + (P.lat - A.lat) * dy) / len2));
      const d = Math.hypot(P.lon - (A.lon + t * dx), P.lat - (A.lat + t * dy));
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst > 0 && worstD > tolerance) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const coord = (p: LatLng) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

/** The `markers` parameters (unencoded values) for a plan's start, end, stops and incidents. */
export function markerParams(plan: Pick<RouteMapPlan, "start" | "end" | "stops" | "incidents">): string[] {
  const out = [`size:mid|color:${MAP_COLORS.start}|label:S|${coord(plan.start)}`, `size:mid|color:${MAP_COLORS.end}|label:E|${coord(plan.end)}`];
  if (plan.stops.length) out.push(`size:small|color:${MAP_COLORS.stop}|${plan.stops.map(coord).join("|")}`);
  for (const m of plan.incidents) out.push(m.label ? `size:mid|color:${MAP_COLORS.incident}|label:${m.label}|${coord(m)}` : `size:tiny|color:${MAP_COLORS.incident}|${coord(m)}`);
  return out;
}

const pathParam = (encoded: string) => `color:${MAP_COLORS.route}ff|weight:4|enc:${encoded}`;

function baseQuery(mapType: StaticMapType) {
  const { width, height, scale } = STATIC_MAP_SIZE;
  return `size=${width}x${height}&scale=${scale}&maptype=${mapType}&format=png&language=en`;
}

/** Length of the request URL without the key. */
function urlLength(mapType: StaticMapType, encoded: string, markers: string[]) {
  return `${STATIC_MAPS_ENDPOINT}?${baseQuery(mapType)}&path=${encodeURIComponent(pathParam(encoded))}${markers.map((m) => `&markers=${encodeURIComponent(m)}`).join("")}`.length;
}

/**
 * The route map plan, or null when the report has fewer than two valid GPS points (no line is drawn then).
 * `incidents` are the event-list entries with real coordinates, already numbered by the caller's order.
 */
export function buildRouteMapPlan(report: TripReportDto, incidents: { lat?: number | null; lon?: number | null; title: string }[] = []): RouteMapPlan | null {
  const loc = report.locations;
  const { points, invalid } = orderedRoutePoints(loc?.route);
  if (points.length < 2) return null;
  const stops = (loc?.stops ?? []).filter((s) => s && isValidCoord(s.lat, s.lon)).slice(0, 40).map((s) => ({ lat: s.lat as number, lon: s.lon as number }));
  const markers: IncidentMarker[] = incidents.filter((m) => isValidCoord(m.lat, m.lon)).slice(0, 60).map((m, i) => ({ lat: m.lat as number, lon: m.lon as number, title: m.title, label: LABELS[i] ?? null }));
  const start = points[0];
  const end = points[points.length - 1];
  const markerList = markerParams({ start, end, stops, incidents: markers });

  // Fit the encoded path within the URL limit, simplifying only if needed.
  const budget = STATIC_MAPS_MAX_URL - URL_SAFETY_MARGIN;
  let plotted = points;
  let encoded = encodePolyline(plotted);
  let tolerance = 0.000005;
  while (urlLength("satellite", encoded, markerList) > budget && plotted.length > 2) {
    plotted = simplifyPath(points, tolerance);
    encoded = encodePolyline(plotted);
    tolerance *= 1.6;
  }
  const simplified = plotted.length < points.length;
  const all = [...points, ...stops, ...markers];
  const lats = all.map((p) => p.lat);
  const lons = all.map((p) => p.lon);
  return {
    points,
    plotted,
    encodedPath: encoded,
    simplified,
    start,
    end,
    stops,
    incidents: markers,
    bounds: { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLon: Math.min(...lons), maxLon: Math.max(...lons) },
    meta: {
      recordedPoints: typeof loc?.pointCount === "number" ? loc.pointCount : null,
      returnedPoints: typeof loc?.returnedPoints === "number" ? loc.returnedPoints : Array.isArray(loc?.route) ? loc.route.length : null,
      validPoints: points.length,
      invalidPoints: invalid,
      plottedPoints: plotted.length,
      truncated: typeof loc?.pointsTruncated === "boolean" ? loc.pointsTruncated : null,
      simplified,
    },
  };
}

/** The Static Maps request URL. The key is appended last and must never be printed or logged. */
export function staticMapUrl(plan: RouteMapPlan, opts: { key: string; mapType?: StaticMapType }): string {
  const mapType = opts.mapType ?? "roadmap";
  const markers = markerParams(plan).map((m) => `&markers=${encodeURIComponent(m)}`).join("");
  const url = `${STATIC_MAPS_ENDPOINT}?${baseQuery(mapType)}&path=${encodeURIComponent(pathParam(plan.encodedPath))}${markers}&key=${encodeURIComponent(opts.key)}`;
  if (url.length > STATIC_MAPS_MAX_URL) throw new RangeError("Static map URL exceeds the Google limit.");
  return url;
}

/** A keyless Google Maps link (Maps URLs) to the route's area, for the PDF. */
export function googleMapsAreaLink(plan: Pick<RouteMapPlan, "bounds">, mapType: StaticMapType = "roadmap"): string {
  const { minLat, maxLat, minLon, maxLon } = plan.bounds;
  const lat = (minLat + maxLat) / 2;
  const lon = (minLon + maxLon) / 2;
  const span = Math.max(maxLon - minLon, (maxLat - minLat) * 1.6, 0.0005);
  const zoom = Math.max(3, Math.min(18, Math.floor(Math.log2(360 / span))));
  return `https://www.google.com/maps/@?api=1&map_action=map&center=${lat.toFixed(5)},${lon.toFixed(5)}&zoom=${zoom}&basemap=${mapType === "roadmap" ? "roadmap" : "satellite"}`;
}

// ── Image retrieval ──────────────────────────────────────────────────────────

export type MapImageFailure = "disabled" | "no-route" | "cors" | "network" | "timeout" | "http" | "not-image";

export class MapImageError extends Error {
  constructor(
    readonly reason: MapImageFailure,
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "MapImageError";
  }
}

/** Human wording for the PDF when the map image is missing. Never contains the request URL or key. */
export function mapFailureText(e: unknown): string {
  // Checked by name and reason (not instanceof), so it holds across module realms.
  if (!e || typeof e !== "object" || (e as { name?: unknown }).name !== "MapImageError") return "The map image could not be created.";
  const err = e as MapImageError;
  switch (err.reason) {
    case "disabled":
      return "Google Maps is not enabled for this deployment, so no map image is included.";
    case "no-route":
      return "GPS route data is unavailable for this trip.";
    case "cors":
      return "The browser blocked the Google Maps image request (cross-origin or network policy).";
    case "timeout":
      return "Google Maps took too long to return the map image.";
    case "http":
      return err.status === 403
        ? "Google Maps refused the map request (HTTP 403): check that the Maps Static API is enabled for the key and the site is an allowed referrer."
        : `Google Maps returned an error for the map image (HTTP ${err.status ?? "?"}).`;
    case "not-image":
      return "Google Maps did not return an image.";
    default:
      return "The map image could not be retrieved.";
  }
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47];

/**
 * Fetches the static map as PNG bytes for jsPDF (no canvas, no screenshot). Google serves Static Maps with
 * `Access-Control-Allow-Origin: *`; if a browser or network policy still blocks it, the fetch rejects with a TypeError,
 * reported as "cors". Rejects with MapImageError for every failure.
 */
export async function fetchStaticMapImage(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 15_000): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetchImpl(url, { mode: "cors", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch (cause) {
    const name = (cause as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") throw new MapImageError("timeout", "Map request timed out");
    throw new MapImageError("cors", "Map request blocked");
  }
  if (!res.ok) throw new MapImageError("http", "Map request failed", res.status);
  const type = (res.headers.get("content-type") ?? "").toLowerCase();
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!type.startsWith("image/png") || bytes.length < 100 || !PNG_SIG.every((b, i) => bytes[i] === b)) throw new MapImageError("not-image", "Map response was not a PNG");
  return bytes;
}
