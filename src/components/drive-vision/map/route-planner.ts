import { encodePolyline } from "../reports/trip-route-map";
import { googleMapsConfig } from "./google-maps-config";
import { googleMapsAuthFailed, loadGoogleMapsLibrary } from "./google-maps-loader";
import type { AutocompleteSessionToken, ComputeRoutesRequest, GoogleMap, LatLngLiteral, Place, PlacePrediction, PlacesLibrary, Polyline, RouteResult, RoutesLibrary } from "./google-maps-types";

/**
 * Dispatch route planning on the existing Google Maps integration (same key, same bootstrap): address search with
 * Places (New) autocomplete and route calculation with the modern Routes library (`Route.computeRoutes`, Routes API).
 * The legacy DirectionsService is not used. The pure helpers below are unit-tested; the runtime functions only run in
 * the browser when Google Maps is enabled.
 */

export interface PlannerPoint {
  lat: number;
  lon: number;
}

export interface PlannedPlaceValue extends PlannerPoint {
  address: string;
  placeId: string | null;
}

export interface RouteEstimate {
  /** Encoded overview polyline, as sent in DispatchRequest.routePolyline. */
  polyline: string | null;
  distanceM: number | null;
  durationS: number | null;
}

export interface PlaceSuggestion {
  placeId: string;
  primary: string;
  secondary: string | null;
  prediction: PlacePrediction;
}

/** The Routes library allows at most 25 intermediates, matching DispatchRequest.waypoints. */
export const MAX_ROUTE_WAYPOINTS = 25;

export const validCoord = (lat: unknown, lon: unknown): boolean =>
  typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

/** Decodes Google's encoded polyline (precision 1e5). Invalid input yields the points decoded so far. */
export function decodePolyline(encoded: string | null | undefined): PlannerPoint[] {
  if (typeof encoded !== "string" || !encoded) return [];
  const out: PlannerPoint[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const next = (): number | null => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      if (index >= encoded.length) return null;
      b = encoded.charCodeAt(index++) - 63;
      if (b < 0 || b > 63) return null;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && shift < 35);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    const dLat = next();
    const dLon = next();
    if (dLat === null || dLon === null) break;
    lat += dLat;
    lon += dLon;
    out.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return out;
}

/** A stop for the route request: coordinates, plus the Google Place ID when the address came from Places. */
export interface PlannerStop extends PlannerPoint {
  placeId?: string | null;
}

/** Only what the dispatch editor needs from Route.computeRoutes (the request's required field mask). */
export const ROUTE_FIELDS = ["path", "distanceMeters", "durationMillis", "viewport"] as const;

type PlaceCtor = PlacesLibrary["Place"];

/** Backend lat/lon → Google's { lat, lng } (longitude is `lng`). */
export const toLatLngLiteral = (p: PlannerPoint): LatLngLiteral => ({ lat: p.lat, lng: p.lon });

/** A Place (by Place ID) when one is known and the Place class is available, else the coordinates. */
export function routeLocation(stop: PlannerStop, PlaceClass: PlaceCtor | null): LatLngLiteral | Place {
  const id = typeof stop.placeId === "string" ? stop.placeId.trim() : "";
  return id && PlaceClass ? new PlaceClass({ id }) : toLatLngLiteral(stop);
}

/**
 * The Route.computeRoutes request: driving, intermediates in the user's order (never optimised), and the minimal
 * field mask. Call only when routeRequestProblem returned null.
 */
export function buildComputeRoutesRequest(origin: PlannerStop, destination: PlannerStop, waypoints: readonly PlannerStop[], PlaceClass: PlaceCtor | null): ComputeRoutesRequest {
  return {
    origin: routeLocation(origin, PlaceClass),
    destination: routeLocation(destination, PlaceClass),
    intermediates: waypoints.map((w) => ({ location: routeLocation(w, PlaceClass) })),
    travelMode: "DRIVING",
    optimizeWaypointOrder: false,
    fields: [...ROUTE_FIELDS],
  };
}

const coordOf = (v: unknown): number | null => {
  const n = typeof v === "function" ? (v as () => unknown)() : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** The route's path as plain points (LatLngAltitude has numeric lat/lng; LatLng has methods). Invalid points dropped. */
export function routePathPoints(route: Pick<RouteResult, "path"> | null | undefined): PlannerPoint[] {
  const out: PlannerPoint[] = [];
  for (const p of route?.path ?? []) {
    const lat = coordOf((p as { lat: unknown })?.lat);
    const lon = coordOf((p as { lng: unknown })?.lng);
    if (lat !== null && lon !== null && validCoord(lat, lon)) out.push({ lat, lon });
  }
  return out;
}

/**
 * Totals for the dispatch from one computed route: the path encoded as a polyline (precision 1e5, the app's existing
 * encoder), distanceMeters, and durationMillis / 1000 — rounded; missing or non-finite values stay null. Null when the
 * route has no drawable path, so nothing is saved for it.
 */
export function summarizeRoute(route: RouteResult | null | undefined): RouteEstimate | null {
  const points = routePathPoints(route);
  if (points.length < 2) return null;
  const d = route?.distanceMeters;
  const t = route?.durationMillis;
  return {
    polyline: encodePolyline(points),
    distanceM: typeof d === "number" && Number.isFinite(d) && d >= 0 ? Math.round(d) : null,
    durationS: typeof t === "number" && Number.isFinite(t) && t >= 0 ? Math.round(t / 1000) : null,
  };
}

const KEY_PARAM = /([?&]key=)[^&\s]+/gi;
const clean = (v: unknown) => (typeof v === "string" ? v.replace(KEY_PARAM, "$1…").slice(0, 200) : "");

/**
 * A readable message for a failed route calculation, with a diagnostic code but never the API key. The Routes library
 * documents no error classes, so the error's `name`, `code` and text are inspected.
 */
export function describeRouteError(err: unknown, keyRejected = false): string {
  if (keyRejected) return "Google rejected the Maps API key for this site. Check the key's HTTP referrer restrictions and billing.";
  if (err instanceof RoutePlannerUnavailable || err instanceof NoRouteFound) return err.message;
  const e = (err && typeof err === "object" ? err : {}) as { name?: unknown; code?: unknown; message?: unknown };
  const name = clean(e.name);
  const code = clean(e.code);
  const text = `${name} ${code} ${clean(e.message)}`;
  const diag = [name, code].filter((x) => x && x !== "Error").join(" · ");
  const suffix = diag ? ` (${diag})` : "";
  if (/PERMISSION_DENIED|REQUEST_DENIED|ApiNotActivated|ApiTargetBlocked|not (been )?(enabled|activated|authori[sz]ed)|RefererNotAllowed|referer|API[_ ]?key|InvalidKey/i.test(text))
    return `Google refused the route request: the Maps API key must allow the Routes API for this site${suffix}.`;
  if (/INVALID_ARGUMENT|INVALID_REQUEST|NOT_FOUND/i.test(text)) return `Google couldn't use one of the places for routing. Re-select the origin, destination and waypoints${suffix}.`;
  if (/NetworkError|Failed to fetch|network|timed? ?out|UNAVAILABLE|DEADLINE/i.test(text)) return `Couldn't reach Google to calculate the route. Check the connection and try again${suffix}.`;
  if (/OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|quota/i.test(text)) return `Google's route quota is exhausted for now. Try again later${suffix}.`;
  return `Google couldn't calculate this route${suffix}.`;
}

/** A route request is possible only with a valid origin and destination and ≤ 25 valid waypoints. */
export function routeRequestProblem(origin: PlannerPoint | null, destination: PlannerPoint | null, waypoints: readonly PlannerPoint[]): string | null {
  if (!origin || !validCoord(origin.lat, origin.lon)) return "Choose the origin first.";
  if (!destination || !validCoord(destination.lat, destination.lon)) return "Choose the destination first.";
  if (waypoints.length > MAX_ROUTE_WAYPOINTS) return `Use ${MAX_ROUTE_WAYPOINTS} waypoints or fewer.`;
  if (waypoints.some((w) => !validCoord(w.lat, w.lon))) return "Every waypoint needs a selected location.";
  return null;
}

/** Route distance in km for the journey summary: "11.2 km" ("0.4 km" for short routes); "—" when unknown. */
export function formatRouteKm(m: number | null | undefined): string {
  if (typeof m !== "number" || !Number.isFinite(m) || m < 0) return "—";
  return `${(Math.round(m / 100) / 10).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

/** Travel time for people: "< 1 min", "25 min", "1 h", "1 h 5 min"; "—" when unknown. */
export function formatTravelTime(s: number | null | undefined): string {
  if (typeof s !== "number" || !Number.isFinite(s) || s < 0) return "—";
  const min = Math.round(s / 60);
  if (min < 1) return "< 1 min";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** "3.2 km" / "850 m"; "—" when unknown. */
export function formatMeters(m: number | null | undefined): string {
  if (typeof m !== "number" || !Number.isFinite(m)) return "—";
  return m >= 1000 ? `${(Math.round(m / 100) / 10).toLocaleString("en-US")} km` : `${Math.round(m)} m`;
}

// ── Runtime (browser, Google Maps enabled) ───────────────────────────────────

export class RoutePlannerUnavailable extends Error {}
export class NoRouteFound extends Error {}

function apiKeyOrThrow(): string {
  const config = googleMapsConfig();
  if (!config.enabled) throw new RoutePlannerUnavailable("Google Maps is disabled, so address search and route calculation are unavailable.");
  return config.apiKey;
}

export async function newPlacesSession(): Promise<AutocompleteSessionToken> {
  const places = await loadGoogleMapsLibrary(apiKeyOrThrow(), "places");
  return new places.AutocompleteSessionToken();
}

/** Address suggestions for the typed text (Places API (New) autocomplete). */
export async function searchPlaces(input: string, sessionToken?: AutocompleteSessionToken): Promise<PlaceSuggestion[]> {
  const text = input.trim();
  if (text.length < 3) return [];
  const places = await loadGoogleMapsLibrary(apiKeyOrThrow(), "places");
  const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: text, sessionToken });
  return (suggestions ?? []).flatMap((s) => {
    const p = s.placePrediction;
    if (!p?.placeId) return [];
    return [{ placeId: p.placeId, primary: p.mainText?.text ?? p.text?.text ?? "", secondary: p.secondaryText?.text ?? null, prediction: p }];
  });
}

/** The selected suggestion's coordinates and formatted address. Rejects when Google returns no location. */
export async function resolvePlace(s: PlaceSuggestion): Promise<PlannedPlaceValue> {
  const { place } = await s.prediction.toPlace().fetchFields({ fields: ["id", "formattedAddress", "displayName", "location"] });
  const lat = place.location?.lat();
  const lon = place.location?.lng();
  if (!validCoord(lat, lon)) throw new Error("Google returned no location for this address.");
  const address = place.formattedAddress || place.displayName || [s.primary, s.secondary].filter(Boolean).join(", ");
  return { lat: lat as number, lon: lon as number, address: address.slice(0, 300), placeId: (place.id || s.placeId).slice(0, 300) };
}

export interface ComputedRoute {
  estimate: RouteEstimate;
  /** The Route object, for createPolylines() and its viewport. */
  route: RouteResult;
}

/**
 * Route.computeRoutes with the given libraries (injectable for tests). Rejects with NoRouteFound when Google returns
 * no route or a route without a path; other failures are Google's own errors (see describeRouteError).
 */
export async function computeRouteWith(libs: { Route: RoutesLibrary["Route"]; Place: PlaceCtor | null }, origin: PlannerStop, destination: PlannerStop, waypoints: readonly PlannerStop[]): Promise<ComputedRoute> {
  const problem = routeRequestProblem(origin, destination, waypoints);
  if (problem) throw new RoutePlannerUnavailable(problem);
  const { routes } = await libs.Route.computeRoutes(buildComputeRoutesRequest(origin, destination, waypoints, libs.Place));
  const route = routes?.[0];
  if (!route) throw new NoRouteFound("Google found no driving route between these places.");
  const estimate = summarizeRoute(route);
  if (!estimate) throw new NoRouteFound("Google returned a route without a path, so nothing can be drawn or saved.");
  return { estimate, route };
}

/** Driving route through the waypoints in the given order (never re-ordered), via the shared Maps loader. */
export async function computeRoute(origin: PlannerStop, destination: PlannerStop, waypoints: readonly PlannerStop[]): Promise<ComputedRoute> {
  const problem = routeRequestProblem(origin, destination, waypoints);
  if (problem) throw new RoutePlannerUnavailable(problem);
  const key = apiKeyOrThrow();
  const routes = await loadGoogleMapsLibrary(key, "routes");
  const wantsPlace = [origin, destination, ...waypoints].some((p) => typeof p.placeId === "string" && p.placeId.trim());
  // Place IDs need the Place class (Places library, already used for address search); coordinates work without it.
  const Place = wantsPlace ? await loadGoogleMapsLibrary(key, "places").then((l) => l.Place ?? null, () => null) : null;
  return computeRouteWith({ Route: routes.Route, Place }, origin, destination, waypoints);
}

/** True once Google rejected the key on this page (for describeRouteError). */
export const routeKeyRejected = () => googleMapsAuthFailed();

/**
 * The calculated route on an existing map: route.createPolylines() attached to the map, the map fitted to the route's
 * viewport. Showing a new route removes the previous polylines first, so lines never pile up.
 */
/** fitBounds padding (px) for a computed route. */
export const ROUTE_FIT_PADDING = { top: 96, right: 56, bottom: 48, left: 48 };

export class RouteOverlay {
  private lines: Polyline[] = [];

  show(route: RouteResult, map: GoogleMap): void {
    this.clear();
    this.lines = route.createPolylines();
    for (const l of this.lines) {
      // A heavier line above the place markers' casing so the computed route reads first on every map type.
      if (typeof l.setOptions === "function") l.setOptions({ strokeWeight: 6, strokeOpacity: 0.95, zIndex: 4 });
      l.setMap(map);
    }
    // Extra top room keeps the route clear of the summary card in the map's top-left corner.
    if (route.viewport) map.fitBounds(route.viewport, ROUTE_FIT_PADDING);
  }

  clear(): void {
    for (const l of this.lines) l.setMap(null);
    this.lines = [];
  }

  get size(): number {
    return this.lines.length;
  }
}
