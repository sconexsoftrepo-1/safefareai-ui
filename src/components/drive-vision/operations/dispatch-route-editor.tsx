"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, Clock3, Loader2, MapPin as MapPinIcon, Navigation, Pencil, Plus, RotateCw, Route as RouteIcon, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fleetService } from "@/features/drive-vision/api/fleet-service";
import { DISPATCH_MAX_WAYPOINTS, type Waypoint } from "@/features/drive-vision/api/types";
import type { LatLon } from "@/features/drive-vision/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { cn } from "@/lib/utils";
import { FormField, fieldA11y } from "../shared/form-field";
import { GeoMap } from "../map/geo-map";
import { googleMapsConfig } from "../map/google-maps-config";
import type { AutocompleteSessionToken, GoogleMap, RouteResult } from "../map/google-maps-types";
import type { MapPin, MapRoute } from "../map/map-types";
import {
  RouteOverlay,
  computeRoute,
  decodePolyline,
  describeRouteError,
  formatRouteKm,
  formatTravelTime,
  newPlacesSession,
  resolvePlace,
  routeKeyRejected,
  routeRequestProblem,
  searchPlaces,
  type PlaceSuggestion,
  type PlannedPlaceValue,
  type PlannerPoint,
} from "../map/route-planner";
import { checkPosition } from "../monitoring/live-fleet-model";
import type { Errors } from "../settings/settings-model";
import { DISPATCH_MAX, routeIsStale, routeSignature, type DispatchField, type DispatchForm, type FormPoint } from "./operations-model";

const coordText = (p: { lat: number; lon: number }) => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;

// ── Route planner state ──────────────────────────────────────────────────────

export interface RoutePlanner {
  mapsEnabled: boolean;
  routing: boolean;
  routeError: string | null;
  /** The places changed after the route was calculated: it must be recalculated (or cleared) before saving. */
  stale: boolean;
  /** Why a route can't be calculated yet, or null. */
  problem: string | null;
  /** Saved polyline points (shown until Google returns a live Route object). */
  planned: PlannerPoint[];
  live: RouteResult | null;
  setMap: (map: GoogleMap | null) => void;
  calculate: () => Promise<void>;
  clearRoute: () => void;
  /** Applies a change to the places; the previous route stays until a new one is calculated. */
  placesChanged: (patch: Partial<DispatchForm>) => void;
}

/**
 * Route state for the journey workspace: Route.computeRoutes through the shared Maps loader (route-planner.ts), the
 * computed route drawn on the workspace map with createPolylines(), stale-route tracking and a debounced automatic
 * recalculation after the places change. A failed calculation never clears places or the previous route.
 */
export function useRoutePlanner(form: DispatchForm, edit: (patch: Partial<DispatchForm>) => void): RoutePlanner {
  const mapsEnabled = googleMapsConfig().enabled;
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [live, setLive] = useState<RouteResult | null>(null);
  const [map, setMap] = useState<GoogleMap | null>(null);
  const overlay = useRef<RouteOverlay | null>(null);
  // Latest props for async callbacks: a result is applied with the latest edit(), and only if the places didn't move.
  const latest = useRef({ form, edit });
  useEffect(() => {
    latest.current = { form, edit };
  });

  const problem = routeRequestProblem(form.originPoint, form.destinationPoint, form.waypoints);
  const signature = routeSignature(form);
  const stale = routeIsStale(form);
  const planned = useMemo(() => decodePolyline(form.route?.polyline), [form.route?.polyline]);

  async function calculate() {
    const f = latest.current.form;
    const o = f.originPoint;
    const d = f.destinationPoint;
    if (routeRequestProblem(o, d, f.waypoints) || !o || !d) return;
    const forPlaces = routeSignature(f);
    setRouting(true);
    setRouteError(null);
    try {
      const { estimate, route } = await computeRoute(o, d, f.waypoints);
      if (routeSignature(latest.current.form) !== forPlaces) return; // places changed meanwhile: the auto-recalculation takes over
      latest.current.edit({ route: { ...estimate, forPlaces } });
      setLive(route);
    } catch (err) {
      setRouteError(describeRouteError(err, routeKeyRejected()));
    } finally {
      setRouting(false);
    }
  }
  const calculateRef = useRef(calculate);
  useEffect(() => {
    calculateRef.current = calculate;
  });

  // Places changed after a route was calculated: recalculate once for the new places (debounced).
  const autoFor = useRef<string | null>(null);
  useEffect(() => {
    if (!stale || !mapsEnabled || problem || routing || autoFor.current === signature) return;
    const timer = setTimeout(() => {
      autoFor.current = signature;
      void calculateRef.current();
    }, 800);
    return () => clearTimeout(timer);
  }, [stale, signature, problem, mapsEnabled, routing]);

  // Draw the computed route on the existing map; a new route replaces the previous polylines.
  useEffect(() => {
    if (!map || !live) {
      overlay.current?.clear();
      return;
    }
    (overlay.current ??= new RouteOverlay()).show(live, map);
  }, [map, live]);
  useEffect(() => () => overlay.current?.clear(), []);

  return {
    mapsEnabled,
    routing,
    routeError,
    stale,
    problem,
    planned,
    live,
    setMap,
    calculate,
    clearRoute: () => {
      setLive(null);
      setRouteError(null);
      autoFor.current = null;
      edit({ route: null });
    },
    placesChanged: (patch) => {
      setRouteError(null);
      edit(patch);
    },
  };
}

// ── Route builder (left panel) ───────────────────────────────────────────────

/** Sequence marker: A (origin), 1…25 (stops), B (destination). */
function StopMarker({ kind, label }: { kind: "origin" | "stop" | "destination"; label: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-[1] grid size-7 shrink-0 place-items-center text-[11.5px] font-bold ring-4 ring-surface",
        kind === "origin" && "rounded-full bg-success text-white",
        kind === "stop" && "size-6 rounded-full border-2 border-ink-subtle bg-surface text-[11px] text-ink",
        kind === "destination" && "rounded-[7px] bg-[#243451] text-white"
      )}
    >
      {label}
    </span>
  );
}

/** Fixed-width marker column, aligned with the input under the caption. */
function MarkerSlot({ children, compact }: { children: React.ReactNode; compact?: boolean }) {
  return <span className={cn("flex w-7 shrink-0 justify-center", compact ? "pt-1.5" : "pt-[22px]")}>{children}</span>;
}

/**
 * "Plan your route": a ride-booking style sequence — A origin, numbered stops, B destination — with Places
 * autocomplete, compact selected-location cards, up to 25 reorderable stops and a prominent Calculate route action.
 */
export function RouteBuilder({ form, errors, planner }: { form: DispatchForm; errors: Errors<DispatchField>; planner: RoutePlanner }) {
  const { mapsEnabled, placesChanged } = planner;
  const setWaypoints = (waypoints: Waypoint[]) => placesChanged({ waypoints });
  const move = (i: number, dir: -1 | 1) => {
    const next = [...form.waypoints];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setWaypoints(next);
  };
  const full = form.waypoints.length >= DISPATCH_MAX_WAYPOINTS;

  return (
    <div className="space-y-3">
      {!mapsEnabled ? <p className="rounded-inner bg-surface px-3 py-2 text-[11.5px] text-ink-muted">Google Maps is disabled: enter addresses and, optionally, coordinates. Route calculation is unavailable.</p> : null}
      <ol className="relative space-y-2.5" aria-label="Route sequence">
        <span aria-hidden className="absolute top-9 bottom-5 left-[13px] w-0 border-l-2 border-dashed border-ink-subtle/40" />
        <li className="flex items-start gap-3">
          <MarkerSlot>
            <StopMarker kind="origin" label="A" />
          </MarkerSlot>
          <div className="min-w-0 flex-1">
            <LocationField
              id="dpf-origin"
              label="Origin"
              caption="Origin"
              placeholder="Where does the journey start?"
              text={form.origin}
              point={form.originPoint}
              error={errors.origin ?? errors.originLat}
              mapsEnabled={mapsEnabled}
              onText={(v) => placesChanged({ origin: v, originPoint: mapsEnabled ? null : form.originPoint })}
              onPlace={(p) => placesChanged({ origin: p.address, originPoint: { lat: p.lat, lon: p.lon, placeId: p.placeId } })}
              onPoint={(p) => placesChanged({ originPoint: p })}
            />
          </div>
        </li>
        {form.waypoints.map((w, i) => (
          <li key={i} className="flex items-start gap-3">
            <MarkerSlot>
              <StopMarker kind="stop" label={String(i + 1)} />
            </MarkerSlot>
            <div className="min-w-0 flex-1">
              <LocationField
                id={`dpf-wp-${i}`}
                label={`Stop ${i + 1}`}
                caption={`Stop ${i + 1}`}
                placeholder="Search a stop"
                text={w.address ?? ""}
                point={{ lat: w.lat, lon: w.lon, placeId: w.placeId ?? null }}
                mapsEnabled={mapsEnabled}
                keepPointOnText
                onText={(v) => setWaypoints(form.waypoints.map((x, k) => (k === i ? { ...x, address: v } : x)))}
                onPlace={(p) => setWaypoints(form.waypoints.map((x, k) => (k === i ? { lat: p.lat, lon: p.lon, address: p.address, ...(p.placeId ? { placeId: p.placeId } : {}) } : x)))}
                onPoint={(p) => p && setWaypoints(form.waypoints.map((x, k) => (k === i ? { ...x, lat: p.lat, lon: p.lon } : x)))}
                actions={
                  <>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move stop ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move stop ${i + 1} down`} disabled={i === form.waypoints.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove stop ${i + 1}`} onClick={() => setWaypoints(form.waypoints.filter((_, k) => k !== i))}>
                      <Trash2 />
                    </Button>
                  </>
                }
              />
            </div>
          </li>
        ))}
        <li className="flex items-start gap-3">
          <MarkerSlot compact>
            <span aria-hidden className="relative z-[1] grid size-5 place-items-center rounded-full border border-dashed border-ink-subtle/60 bg-surface text-ink-muted ring-4 ring-surface">
              <Plus className="size-3" />
            </span>
          </MarkerSlot>
          <div className="min-w-0 flex-1">
            {full ? <p className="py-1 text-[12px] text-ink-muted">Maximum of {DISPATCH_MAX_WAYPOINTS} stops reached.</p> : <AddWaypoint mapsEnabled={mapsEnabled} count={form.waypoints.length} onAdd={(w) => setWaypoints([...form.waypoints, w])} />}
          </div>
        </li>
        <li className="flex items-start gap-3">
          <MarkerSlot>
            <StopMarker kind="destination" label="B" />
          </MarkerSlot>
          <div className="min-w-0 flex-1">
            <LocationField
              id="dpf-destination"
              label="Destination"
              caption="Destination"
              placeholder="Where does it end?"
              text={form.destination}
              point={form.destinationPoint}
              error={errors.destination ?? errors.destinationLat}
              mapsEnabled={mapsEnabled}
              onText={(v) => placesChanged({ destination: v, destinationPoint: mapsEnabled ? null : form.destinationPoint })}
              onPlace={(p) => placesChanged({ destination: p.address, destinationPoint: { lat: p.lat, lon: p.lon, placeId: p.placeId } })}
              onPoint={(p) => placesChanged({ destinationPoint: p })}
            />
          </div>
        </li>
      </ol>
      {errors.waypoints ? (
        <p className="text-xs text-danger" role="alert">
          {errors.waypoints}
        </p>
      ) : null}
      <RouteActions form={form} errors={errors} planner={planner} />
    </div>
  );
}

/**
 * Calculate route under the sequence. Before a route exists (or when it is outdated) it is the prominent next step;
 * once an up-to-date route exists it gives way to a compact summary: distance, duration, stops and status.
 */
function RouteActions({ form, errors, planner }: { form: DispatchForm; errors: Errors<DispatchField>; planner: RoutePlanner }) {
  const { mapsEnabled, routing, problem, stale, routeError } = planner;
  const r = form.route;
  const current = !!r && !stale;
  const calc = (
    <Button type="button" variant={current ? "ghost" : "brand"} size={current ? "xs" : "default"} className={current ? undefined : "h-11 w-full text-[14px]"} onClick={() => void planner.calculate()} disabled={!mapsEnabled || !!problem || routing}>
      {routing ? <Loader2 className="animate-spin" /> : current ? <RotateCw /> : <Navigation />} {routing ? "Calculating route…" : r ? "Recalculate route" : "Calculate route"}
    </Button>
  );
  const stops = form.waypoints.length;
  return (
    <div className="space-y-2">
      {current ? null : calc}
      {mapsEnabled && problem && !r ? <p className="text-center text-[11.5px] text-ink-muted">{problem}</p> : null}
      {r ? (
        <div className={cn("rounded-[12px] border bg-surface px-3 py-2.5", stale ? "border-warning/50" : "border-line")} role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <RouteStatus routing={routing} stale={stale} />
            <span className="flex items-center">
              {current ? calc : null}
              <Button type="button" variant="ghost" size="xs" onClick={planner.clearRoute} disabled={routing}>
                <X /> Clear
              </Button>
            </span>
          </div>
          <dl className={cn("mt-1.5 grid grid-cols-3 gap-2", stale && "opacity-55")}>
            <RouteStat label="Distance" value={formatRouteKm(r.distanceM)} />
            <RouteStat label="Duration" value={formatTravelTime(r.durationS)} />
            <RouteStat label="Stops" value={String(stops)} />
          </dl>
        </div>
      ) : null}
      {stale && !routeError && !routing ? (
        <p className="flex items-start gap-1.5 text-[12px] text-ink" role="status">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
          {mapsEnabled && !problem ? "Places changed — recalculate the route." : "Places changed — this route won't be saved. Recalculate it or clear it."}
        </p>
      ) : null}
      {routeError ? (
        <p className="text-xs text-danger" role="alert">
          {routeError}
          {r ? " The previous route is kept." : ""}
        </p>
      ) : errors.routePolyline && !stale ? (
        <p className="text-xs text-danger" role="alert">
          {errors.routePolyline}
        </p>
      ) : null}
    </div>
  );
}

function RouteStatus({ routing, stale }: { routing: boolean; stale: boolean }) {
  if (routing)
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-muted">
        <Loader2 className="size-3.5 animate-spin text-brand" aria-hidden /> Calculating…
      </span>
    );
  if (stale)
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink">
        <AlertTriangle className="size-3.5 text-warning" aria-hidden /> Needs recalculation
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-success">
      <CheckCircle2 className="size-3.5" aria-hidden /> Route calculated
    </span>
  );
}

function RouteStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] font-medium tracking-wide text-ink-subtle uppercase">{label}</dt>
      <dd className="truncate text-[14px] font-bold text-ink tabular">{value}</dd>
    </div>
  );
}

// ── Advanced arrival settings ────────────────────────────────────────────────

/** Geofence radii and arrival dwell, collapsed by default. Blank = server default (nothing sent), as before. */
export function AdvancedArrivalSettings({ form, edit, errors }: { form: DispatchForm; edit: (patch: Partial<DispatchForm>) => void; errors: Errors<DispatchField> }) {
  const hasError = !!(errors.originRadiusM || errors.destinationRadiusM || errors.destinationDwellSeconds);
  const [open, setOpen] = useState(false);
  const shown = open || hasError;
  const set = [form.originRadiusM, form.destinationRadiusM, form.destinationDwellSeconds].filter((v) => v.trim()).length;
  const panelId = useId();
  return (
    <div>
      <DisclosureButton title="Advanced arrival settings" summary={set ? `${set} custom value${set === 1 ? "" : "s"}` : "Server defaults"} open={shown} controls={panelId} onToggle={() => setOpen((o) => !o)} />
      {shown ? (
        <div id={panelId} className="space-y-2 px-3.5 pb-3.5">
          <div className="grid grid-cols-3 gap-2">
            <UnitField id="dpf-originRadiusM" label="Origin radius" unit="m" value={form.originRadiusM} error={errors.originRadiusM} onChange={(v) => edit({ originRadiusM: v })} />
            <UnitField id="dpf-destinationRadiusM" label="Destination radius" unit="m" value={form.destinationRadiusM} error={errors.destinationRadiusM} onChange={(v) => edit({ destinationRadiusM: v })} />
            <UnitField id="dpf-destinationDwellSeconds" label="Arrival dwell" unit="s" value={form.destinationDwellSeconds} error={errors.destinationDwellSeconds} onChange={(v) => edit({ destinationDwellSeconds: v })} />
          </div>
          {[errors.originRadiusM, errors.destinationRadiusM, errors.destinationDwellSeconds].filter(Boolean).map((e) => (
            <p key={e} className="text-xs text-danger" role="alert">
              {e}
            </p>
          ))}
          <p className="text-[11px] text-ink-subtle">Radius 20–5000 m · dwell 10–3600 s (time inside the destination zone before arrival). Blank uses the server default.</p>
        </div>
      ) : null}
    </div>
  );
}

/** Header row of a collapsed optional group: title, one-line state, chevron. */
export function DisclosureButton({ title, summary, open, controls, onToggle }: { title: string; summary: string; open: boolean; controls: string; onToggle: () => void }) {
  return (
    <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none focus-visible:ring-inset" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink">{title}</span>
        <span className="block truncate text-[11.5px] text-ink-muted">{summary}</span>
      </span>
      <ChevronDown className={cn("size-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
    </button>
  );
}

function UnitField({ id, label, unit, value, error, onChange }: { id: string; label: string; unit: string; value: string; error?: string; onChange: (v: string) => void }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block truncate text-[11.5px] font-medium text-ink-muted">
        {label}
      </label>
      <div className="relative">
        <Input id={id} aria-invalid={error ? true : undefined} inputMode="numeric" placeholder="Default" className="h-9 pr-7 text-[13px]" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ""))} />
        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[11.5px] text-ink-subtle">{unit}</span>
      </div>
    </div>
  );
}

// ── Map panel (right side) ───────────────────────────────────────────────────

/**
 * The workspace map: origin (A), numbered stops and destination (B) markers, the computed route drawn with
 * createPolylines() (or a saved route's polyline), and floating route feedback.
 */
/** The saved planned route drawn on the route editor's map. */
const PLANNED_ROUTE_COLOR = "#1E5AA8";

export function RouteMapPanel({ form, planner, className }: { form: DispatchForm; planner: RoutePlanner; className?: string }) {
  const { live, planned, stale, routing, routeError, mapsEnabled, problem } = planner;
  const origin = form.originPoint;
  const destination = form.destinationPoint;
  const signature = routeSignature(form);
  // Saved planned route: blue (it referenced var(--dv-series-2), which is the theme's coral, not blue); dimmed when stale.
  const routes: MapRoute[] = !live && planned.length > 1 ? [{ id: "planned", points: planned, color: PLANNED_ROUTE_COLOR, dim: stale }] : [];
  const pins: MapPin[] = [
    ...(origin ? [{ id: "o", kind: "start" as const, lat: origin.lat, lon: origin.lon, title: `Origin${form.origin ? ` · ${form.origin}` : ""}`, glyph: "A" }] : []),
    ...form.waypoints.map((w, i) => ({ id: `w${i}`, kind: "stop" as const, lat: w.lat, lon: w.lon, title: w.address || `Stop ${i + 1}`, glyph: String(i + 1) })),
    ...(destination ? [{ id: "d", kind: "end" as const, lat: destination.lat, lon: destination.lon, title: `Destination${form.destination ? ` · ${form.destination}` : ""}`, glyph: "B" }] : []),
  ];
  const pinPoints = pins.map((p) => ({ lat: p.lat, lon: p.lon }));
  // Camera: the whole route (its polyline + every place) once there is one; just the origin → a city-level view of
  // it; nothing chosen yet → the fleet's reported vehicle positions (GET /monitor/realtime, read-only); else GeoMap's
  // own initial view. No new default location is introduced.
  const fleetArea = useFleetArea(mapsEnabled && pins.length === 0 && planned.length < 2);
  const routePoints = stale ? [] : planned;
  const fit = pinPoints.length || routePoints.length ? [...routePoints, ...pinPoints] : fleetArea;
  const fitKey = pinPoints.length || routePoints.length ? `route:${signature}:${stale ? "" : (form.route?.polyline?.length ?? 0)}` : `fleet:${fleetArea.length}`;
  const focus = pins.length === 1 && routePoints.length < 2 ? { lat: pins[0].lat, lon: pins[0].lon, zoom: SINGLE_PLACE_ZOOM } : null;
  const r = form.route;

  return (
    <div className={cn("relative h-full min-h-0", className)}>
      <GeoMap
        ariaLabel="Journey route map"
        className="h-full min-h-[360px] rounded-none"
        routes={routes}
        pins={pins}
        fitPoints={fit.length ? fit : undefined}
        fitKey={fitKey}
        focus={focus}
        showLegend={false}
        controlsPosition="right"
        dataNote="Places and route chosen in this journey"
        onMapReady={planner.setMap}
      />
      <div className="pointer-events-none absolute top-3 left-3 z-[2] max-w-[calc(100%-5rem)] sm:max-w-sm">
        <div className="pointer-events-auto rounded-[12px] border border-line bg-surface/95 px-3 py-2 shadow-card backdrop-blur" role="status" aria-live="polite">
          {routing ? (
            <p className="flex items-center gap-2 text-[13px] font-medium text-ink">
              <Loader2 className="size-4 animate-spin text-brand" aria-hidden /> Calculating route…
            </p>
          ) : !origin || !destination ? (
            <p className="flex items-center gap-2 text-[13px] text-ink-muted">
              <MapPinIcon className="size-4 text-brand" aria-hidden /> Add an origin and destination to plan your route.
            </p>
          ) : r ? (
            <div>
              {stale ? (
                <p className="mb-1 inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-ink">
                  <AlertTriangle className="size-3 text-warning" aria-hidden /> Needs recalculation
                </p>
              ) : null}
              <div className={cn("flex items-center gap-4", stale && "opacity-60")}>
                <span className="flex items-center gap-1.5">
                  <RouteIcon className="size-4 text-brand" aria-hidden />
                  <span className="text-[15px] font-bold text-ink tabular">{formatRouteKm(r.distanceM)}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock3 className="size-4 text-ink-muted" aria-hidden />
                  <span className="text-[15px] font-bold text-ink tabular">{formatTravelTime(r.durationS)}</span>
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                {form.waypoints.length} stop{form.waypoints.length === 1 ? "" : "s"} · {stale ? "Places changed" : "Driving estimate"}
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <p className="text-[13px] text-ink-muted">{mapsEnabled ? (problem ?? "Ready to calculate the route.") : "Route calculation needs Google Maps."}</p>
              {mapsEnabled && !problem ? (
                <Button type="button" size="sm" variant="brand" onClick={() => void planner.calculate()}>
                  <Navigation /> Calculate
                </Button>
              ) : null}
            </div>
          )}
          {routeError && !routing ? <p className="mt-1 text-[11.5px] text-danger">{routeError}</p> : null}
        </div>
      </div>
    </div>
  );
}

const SINGLE_PLACE_ZOOM = 13;

/**
 * The fleet's operating area for the initial camera: the reported positions of the tenant's vehicles from the existing
 * realtime read (tenant-scoped by useApiQuery). Invalid / no-fix positions are skipped; any failure → [] (GeoMap keeps
 * its own initial view). Fetched only while the map has nothing else to show.
 */
function useFleetArea(enabled: boolean): LatLon[] {
  const q = useApiQuery(enabled ? "journey:fleet-area" : null, () => fleetService.realtime());
  return useMemo(() => {
    const out: LatLon[] = [];
    for (const d of q.data?.data.devices ?? []) {
      const p = checkPosition(d);
      if (p.ok) out.push({ lat: p.lat, lon: p.lon });
    }
    return out;
  }, [q.data]);
}

// ── Location inputs ──────────────────────────────────────────────────────────

/**
 * A place in the sequence. With Maps: a compact selected-location card once a suggestion was chosen ("Change" goes
 * back to the search input); otherwise the Places search input. Without Maps: address text plus optional coordinates.
 */
function LocationField(props: LocationFieldProps & { caption: string }) {
  const { caption, ...rest } = props;
  return (
    <div className="min-w-0">
      <p aria-hidden className="mb-1 text-[10.5px] leading-[14px] font-semibold tracking-wide text-ink-muted uppercase">
        {caption}
      </p>
      <LocationInput {...rest} />
    </div>
  );
}

interface LocationFieldProps {
  id: string;
  label: string;
  placeholder: string;
  text: string;
  point: FormPoint | null;
  error?: string;
  mapsEnabled: boolean;
  onText: (v: string) => void;
  onPlace: (p: PlannedPlaceValue) => void;
  onPoint: (p: FormPoint | null) => void;
  keepPointOnText?: boolean;
  actions?: React.ReactNode;
}

function LocationInput({
  id,
  label,
  placeholder,
  text,
  point,
  error,
  mapsEnabled,
  onText,
  onPlace,
  onPoint,
  keepPointOnText,
  actions,
}: LocationFieldProps) {
  const [editing, setEditing] = useState(false);
  if (mapsEnabled && point && text.trim() && !editing) {
    const [primary, ...rest] = text.split(",");
    return (
      <div className={cn("group flex min-h-10 items-center gap-2 rounded-[12px] border bg-surface px-3 py-1.5 shadow-xs", error ? "border-danger" : "border-line")}>
        <div className="min-w-0 flex-1">
          <p className="sr-only">{label}</p>
          <p className="truncate text-[13px] font-semibold text-ink" title={text}>
            {primary.trim()}
          </p>
          <p className="truncate text-[11.5px] text-ink-muted" title={coordText(point)}>
            {rest.join(",").trim() || coordText(point)}
          </p>
        </div>
        <span className="flex shrink-0 items-center">
          <Button type="button" size="icon-xs" variant="ghost" aria-label={`Change ${label.toLowerCase()}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          {actions}
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-1">
      <div className="min-w-0 flex-1">
        <PlaceInput
          id={id}
          label={label}
          hideLabel
          placeholder={placeholder}
          text={text}
          point={point}
          error={error}
          mapsEnabled={mapsEnabled}
          autoFocus={editing}
          keepPointOnText={keepPointOnText}
          onText={onText}
          onPlace={(p) => {
            setEditing(false);
            onPlace(p);
          }}
          onPoint={onPoint}
          onCancel={editing && point ? () => setEditing(false) : undefined}
        />
      </div>
      {actions ? <span className="flex shrink-0 items-center pt-1.5">{actions}</span> : null}
    </div>
  );
}

function AddWaypoint({ mapsEnabled, count, onAdd }: { mapsEnabled: boolean; count: number; onAdd: (w: Waypoint) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  if (!open)
    return (
      <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-1 text-[12.5px] font-semibold text-brand hover:underline focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none" onClick={() => setOpen(true)}>
        Add stop <span className="font-normal text-ink-muted">{count ? `${count}/${DISPATCH_MAX_WAYPOINTS}` : "optional"}</span>
      </button>
    );
  const manualPoint = parsePoint(lat, lon);
  return (
    <div className="space-y-2">
      {mapsEnabled ? (
        <PlaceInput
          id="dpf-wp-new"
          label="New stop"
          hideLabel
          placeholder="Search a stop"
          text={text}
          point={null}
          mapsEnabled
          autoFocus
          onText={setText}
          onPlace={(p) => {
            onAdd({ lat: p.lat, lon: p.lon, address: p.address, ...(p.placeId ? { placeId: p.placeId } : {}) });
            setText("");
            setOpen(false);
          }}
          onPoint={() => undefined}
          onCancel={() => (setText(""), setOpen(false))}
        />
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input aria-label="Stop address" placeholder="Address (optional)" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
            <Input aria-label="Stop latitude" placeholder="Latitude" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
            <Input aria-label="Stop longitude" placeholder="Longitude" inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!manualPoint}
              onClick={() => {
                if (!manualPoint) return;
                onAdd({ lat: manualPoint.lat, lon: manualPoint.lon, ...(text.trim() ? { address: text.trim() } : {}) });
                setText("");
                setLat("");
                setLon("");
                setOpen(false);
              }}
            >
              Add
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function parsePoint(lat: string, lon: string): FormPoint | null {
  if (!lat.trim() || !lon.trim()) return null;
  const a = Number(lat);
  const b = Number(lon);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lon: b, placeId: null } : null;
}

/**
 * An address input. Maps enabled: suggestions from Places as you type (debounced); choosing one fixes the location.
 * Typing again clears the location (unless `keepPointOnText`). Maps disabled: optional manual coordinates.
 */
function PlaceInput({
  id,
  label,
  text,
  point,
  error,
  mapsEnabled,
  onText,
  onPlace,
  onPoint,
  hideLabel,
  keepPointOnText,
  autoFocus,
  placeholder,
  onCancel,
}: {
  id: string;
  label: string;
  text: string;
  point: FormPoint | null;
  error?: string;
  mapsEnabled: boolean;
  onText: (v: string) => void;
  onPlace: (p: PlannedPlaceValue) => void;
  onPoint: (p: FormPoint | null) => void;
  hideLabel?: boolean;
  keepPointOnText?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  /** Shown as a small × in the input: leave the search without changing anything. */
  onCancel?: () => void;
}) {
  const listId = useId();
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const token = useRef<AutocompleteSessionToken | null>(null);
  const [lat, setLat] = useState(point ? String(point.lat) : "");
  const [lon, setLon] = useState(point ? String(point.lon) : "");

  useEffect(() => {
    if (!mapsEnabled || query === null || query.trim().length < 3) return;
    let active = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      setFailure(null);
      try {
        token.current ??= await newPlacesSession();
        const found = await searchPlaces(query, token.current);
        if (active) setSuggestions(found);
      } catch (err) {
        if (active) {
          setSuggestions([]);
          setFailure(err instanceof Error ? err.message : "Address search failed.");
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, mapsEnabled]);

  async function choose(s: PlaceSuggestion) {
    setSuggestions([]);
    setQuery(null);
    try {
      const p = await resolvePlace(s);
      token.current = null; // a selection ends the Places session
      onPlace(p);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Couldn't read this address.");
    }
  }

  const max = id === "dpf-origin" ? DISPATCH_MAX.origin : id === "dpf-destination" ? DISPATCH_MAX.destination : 300;
  return (
    <FormField id={id} label={label} error={error} labelClassName={hideLabel ? "sr-only" : undefined}>
      <div className="relative">
        <Input
          {...fieldA11y(id, error)}
          autoFocus={autoFocus}
          maxLength={max}
          value={text}
          placeholder={placeholder ?? (mapsEnabled ? "Search an address" : "Address")}
          className={cn("h-10 rounded-[12px] text-[13px]", onCancel && "pr-9")}
          role={mapsEnabled ? "combobox" : undefined}
          aria-expanded={mapsEnabled ? suggestions.length > 0 : undefined}
          aria-controls={mapsEnabled ? listId : undefined}
          aria-autocomplete={mapsEnabled ? "list" : undefined}
          onChange={(e) => {
            onText(e.target.value);
            if (mapsEnabled) {
              setQuery(e.target.value);
              if (e.target.value.trim().length < 3) setSuggestions([]);
            }
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            if (suggestions.length) setSuggestions([]);
            else onCancel?.();
          }}
        />
        {searching ? <Loader2 className={cn("absolute top-3 size-4 animate-spin text-ink-subtle", onCancel ? "right-9" : "right-3")} aria-hidden /> : null}
        {onCancel ? (
          <button type="button" className="absolute top-2 right-2 rounded-full p-1 text-ink-subtle hover:bg-surface-muted hover:text-ink" aria-label={`Stop editing ${label.toLowerCase()}`} onClick={onCancel}>
            <X className="size-3.5" />
          </button>
        ) : null}
        {suggestions.length > 0 ? (
          <ul id={listId} role="listbox" className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-inner border border-line bg-surface shadow-lg">
            {suggestions.map((s) => (
              <li key={s.placeId} role="option" aria-selected={false}>
                <button type="button" className="block w-full px-3 py-2 text-left text-[12.5px] hover:bg-surface-muted focus:bg-surface-muted focus:outline-none" onClick={() => void choose(s)}>
                  <span className="font-medium text-ink">{s.primary}</span>
                  {s.secondary ? <span className="block text-[11.5px] text-ink-muted">{s.secondary}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {failure ? <p className="mt-1 text-xs text-danger">{failure}</p> : null}
      {mapsEnabled ? (
        point ? null : text.trim() && !searching && !suggestions.length ? (
          <p className="mt-1 text-[11px] text-ink-subtle">Not located — choose a suggestion to set the coordinates.</p>
        ) : null
      ) : (
        <div className={cn("mt-1.5 grid grid-cols-2 gap-2", keepPointOnText && "hidden")}>
          <Input
            aria-label={`${label} latitude`}
            placeholder="Latitude (optional)"
            inputMode="decimal"
            value={lat}
            onChange={(e) => {
              setLat(e.target.value);
              onPoint(parsePoint(e.target.value, lon));
            }}
          />
          <Input
            aria-label={`${label} longitude`}
            placeholder="Longitude (optional)"
            inputMode="decimal"
            value={lon}
            onChange={(e) => {
              setLon(e.target.value);
              onPoint(parsePoint(lat, e.target.value));
            }}
          />
        </div>
      )}
    </FormField>
  );
}
