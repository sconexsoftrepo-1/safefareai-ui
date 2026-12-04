// Dispatch "Calculate route" on Google's modern Routes library (Route.computeRoutes), replacing the legacy
// DirectionsService. MOCKED ONLY: `google.maps.importLibrary`, `Route`, `Place` and polylines are test doubles; no key
// is used and nothing reaches Google.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");

const ROOT = path.join(__dirname, "..");
const same = (got, want, msg) => assert.equal(JSON.stringify(got), JSON.stringify(want), msg);
const ENABLED = { NEXT_PUBLIC_GOOGLE_MAPS_ENABLED: "true", NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "test-placeholder-not-a-key" };

/** A realm whose window already has `google.maps.importLibrary` (a test double), so no script is ever added. */
function realmWith(libs) {
  const imports = [];
  const window = {
    google: {
      maps: {
        importLibrary: async (name) => {
          imports.push(name);
          if (!(name in libs)) throw new Error(`unknown library ${name}`);
          return libs[name];
        },
      },
    },
    document: { createElement: () => assert.fail("no script may be created") },
  };
  const realm = createRealm({ window, Intl, Date, URL, TextDecoder, TextEncoder, process: { env: ENABLED } });
  return { realm, imports, planner: realm.require("components/drive-vision/map/route-planner"), loader: realm.require("components/drive-vision/map/google-maps-loader") };
}

class FakePlace {
  constructor(opts) {
    this.id = opts.id;
  }
}

function fakeRoute(overrides = {}) {
  const lines = [];
  return {
    lines,
    path: [
      { lat: 17.4448, lng: 78.4664, altitude: 0 },
      { lat: 17.4435, lng: 78.4501, altitude: 0 },
      { lat: 17.4474, lng: 78.3762, altitude: 0 },
    ],
    distanceMeters: 11234.6,
    durationMillis: 1_501_400,
    viewport: { id: "bounds" },
    createPolylines() {
      const made = [0, 1].map((i) => ({ i, map: undefined, setMap(m) { this.map = m; } }));
      lines.push(...made);
      return made;
    },
    ...overrides,
  };
}

const BASE_LIBS = { maps: { Map: class {} }, core: { LatLngBounds: class {}, ControlPosition: {}, event: {} } };
const ORIGIN = { lat: 17.4448, lon: 78.4664, placeId: "ChIJ-begumpet" };
const DEST = { lat: 17.4474, lon: 78.3762, placeId: "ChIJ-hitec" };

// ── Loader ───────────────────────────────────────────────────────────────────

test("RT loader: the routes library loads through the existing bootstrap, once, after maps + core; places is unaffected", async () => {
  const Route = { computeRoutes: async () => ({ routes: [] }) };
  const { loader, imports } = realmWith({ ...BASE_LIBS, routes: { Route }, places: { Place: FakePlace } });
  const a = await loader.loadGoogleMapsLibrary("k", "routes");
  const b = await loader.loadGoogleMapsLibrary("k", "routes");
  assert.equal(a, b);
  assert.equal(a.Route, Route);
  same(imports, ["maps", "core", "routes"], "singleton: maps/core once, routes once");
  await loader.loadGoogleMapsLibrary("k", "places");
  same(imports, ["maps", "core", "routes", "places"]);
});

test("RT loader: a failed library load is retryable (not cached)", async () => {
  const { loader, imports } = realmWith({ ...BASE_LIBS });
  await assert.rejects(() => loader.loadGoogleMapsLibrary("k", "routes"), /unknown library routes/);
  await assert.rejects(() => loader.loadGoogleMapsLibrary("k", "routes"));
  assert.equal(imports.filter((n) => n === "routes").length, 2);
});

test("RT source: the legacy DirectionsService / DirectionsRenderer / waypoints request are gone from the dispatch planner", () => {
  for (const f of ["src/components/drive-vision/map/route-planner.ts", "src/components/drive-vision/map/google-maps-types.ts", "src/components/drive-vision/operations/dispatch-route-editor.tsx"]) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(src, /DirectionsService|DirectionsRenderer|DirectionsRequest|overview_polyline|stopover/, f);
  }
  const planner = fs.readFileSync(path.join(ROOT, "src/components/drive-vision/map/route-planner.ts"), "utf8");
  assert.match(planner, /computeRoutes\(/);
  assert.match(planner, /createPolylines\(\)/);
});

// ── Request ──────────────────────────────────────────────────────────────────

test("RT request: Place IDs become Place objects; coordinates map lon → lng; intermediates keep the user's order; minimal field mask", () => {
  const { planner } = realmWith(BASE_LIBS);
  const wps = [
    { lat: 17.44, lon: 78.44, placeId: "ChIJ-w1", address: "Ameerpet" },
    { lat: 17.43, lon: 78.41 },
    { lat: 17.45, lon: 78.39, placeId: "  " },
  ];
  const req = planner.buildComputeRoutesRequest(ORIGIN, { lat: 17.4474, lon: 78.3762 }, wps, FakePlace);
  assert.ok(req.origin instanceof FakePlace);
  assert.equal(req.origin.id, "ChIJ-begumpet");
  same(req.destination, { lat: 17.4474, lng: 78.3762 }, "longitude goes to lng");
  assert.equal(req.intermediates.length, 3);
  assert.equal(req.intermediates[0].location.id, "ChIJ-w1");
  same(req.intermediates[1], { location: { lat: 17.43, lng: 78.41 } });
  same(req.intermediates[2], { location: { lat: 17.45, lng: 78.39 } }, "a blank Place ID falls back to coordinates");
  assert.ok(!("waypoints" in req), "no legacy waypoints property");
  assert.equal(req.travelMode, "DRIVING");
  assert.equal(req.optimizeWaypointOrder, false);
  same(req.fields, ["path", "distanceMeters", "durationMillis", "viewport"]);
  // Without the Place class (Places library unavailable) every stop uses coordinates.
  same(planner.buildComputeRoutesRequest(ORIGIN, DEST, [], null).origin, { lat: 17.4448, lng: 78.4664 });
});

test("RT computeRoutes: called once with the built request; reversing the waypoints reverses the intermediates", async () => {
  const { planner } = realmWith(BASE_LIBS);
  const seen = [];
  const Route = { computeRoutes: async (req) => (seen.push(req), { routes: [fakeRoute()] }) };
  const a = { lat: 17.44, lon: 78.44 };
  const b = { lat: 17.43, lon: 78.41 };
  await planner.computeRouteWith({ Route, Place: FakePlace }, ORIGIN, DEST, [a, b]);
  await planner.computeRouteWith({ Route, Place: FakePlace }, ORIGIN, DEST, [b, a]);
  assert.equal(seen.length, 2);
  same(seen[0].intermediates.map((w) => w.location.lat), [17.44, 17.43]);
  same(seen[1].intermediates.map((w) => w.location.lat), [17.43, 17.44]);
});

test("RT computeRoutes: invalid input never reaches Google", async () => {
  const { planner } = realmWith(BASE_LIBS);
  let calls = 0;
  const Route = { computeRoutes: async () => (calls++, { routes: [fakeRoute()] }) };
  await assert.rejects(() => planner.computeRouteWith({ Route, Place: null }, null, DEST, []), /origin/i);
  await assert.rejects(() => planner.computeRouteWith({ Route, Place: null }, ORIGIN, { lat: 91, lon: 0 }, []), /destination/i);
  await assert.rejects(() => planner.computeRouteWith({ Route, Place: null }, ORIGIN, DEST, [{ lat: Number.NaN, lon: 78 }]), /waypoint/i);
  await assert.rejects(() => planner.computeRouteWith({ Route, Place: null }, ORIGIN, DEST, Array.from({ length: 26 }, () => ({ lat: 17, lon: 78 }))), /25/);
  assert.equal(calls, 0);
});

// ── Result ───────────────────────────────────────────────────────────────────

test("RT result: distance = distanceMeters, duration = durationMillis / 1000 (rounded), path encoded with the app's encoder", async () => {
  const { planner, realm } = realmWith(BASE_LIBS);
  const route = fakeRoute();
  const { estimate } = await planner.computeRouteWith({ Route: { computeRoutes: async () => ({ routes: [route] }) }, Place: null }, ORIGIN, DEST, []);
  assert.equal(estimate.distanceM, 11235);
  assert.equal(estimate.durationS, 1501);
  const enc = realm.require("components/drive-vision/reports/trip-route-map").encodePolyline;
  assert.equal(estimate.polyline, enc([{ lat: 17.4448, lon: 78.4664 }, { lat: 17.4435, lon: 78.4501 }, { lat: 17.4474, lon: 78.3762 }]));
  same(planner.decodePolyline(estimate.polyline), [{ lat: 17.4448, lon: 78.4664 }, { lat: 17.4435, lon: 78.4501 }, { lat: 17.4474, lon: 78.3762 }], "round-trips");
  // LatLng-style points (methods) are read too; non-finite totals stay null instead of being invented.
  const s = planner.summarizeRoute({ path: [{ lat: () => 17.1, lng: () => 78.1 }, { lat: () => 17.2, lng: () => 78.2 }], distanceMeters: undefined, durationMillis: Number.POSITIVE_INFINITY });
  same([s.distanceM, s.durationS], [null, null]);
});

test("RT result: no route, or a route without a path, rejects with a readable message and saves nothing", async () => {
  const { planner } = realmWith(BASE_LIBS);
  for (const response of [{}, { routes: [] }, { routes: null }, { routes: [fakeRoute({ path: [] })] }, { routes: [fakeRoute({ path: undefined })] }]) {
    const err = await planner.computeRouteWith({ Route: { computeRoutes: async () => response }, Place: null }, ORIGIN, DEST, []).catch((e) => e);
    assert.ok(err instanceof planner.NoRouteFound, JSON.stringify(response));
    assert.match(planner.describeRouteError(err), /no driving route|without a path/);
  }
});

test("RT errors: permission / key / network failures get readable messages with a code, never the key", () => {
  const { planner } = realmWith(BASE_LIBS);
  const d = planner.describeRouteError;
  const denied = Object.assign(new Error("Routes API has not been used in project 123 before or it is disabled. https://x?key=AIzaSECRET123"), { name: "MapsRequestError", code: "PERMISSION_DENIED" });
  const msg = d(denied);
  assert.match(msg, /Routes API/);
  assert.match(msg, /PERMISSION_DENIED/);
  assert.doesNotMatch(msg, /AIzaSECRET123/);
  assert.match(d(Object.assign(new Error("RefererNotAllowedMapError"), { name: "MapsRequestError" })), /allow the Routes API/);
  assert.match(d(Object.assign(new Error("Failed to fetch"), { name: "MapsNetworkError" })), /Couldn't reach Google/);
  assert.match(d(new TypeError("Failed to fetch")), /connection/);
  assert.match(d(new Error("x"), true), /rejected the Maps API key/);
  assert.match(d(Object.assign(new Error("bad"), { code: "INVALID_ARGUMENT" })), /Re-select/);
  assert.match(d("weird"), /couldn't calculate/);
});

// ── Drawing ──────────────────────────────────────────────────────────────────

test("RT overlay: createPolylines() attached to the existing map, viewport fitted; recalculation removes the old lines first", () => {
  const { planner } = realmWith(BASE_LIBS);
  const fits = [];
  const map = { fitBounds: (b, pad) => fits.push([b, pad]) };
  const overlay = new planner.RouteOverlay();
  const first = fakeRoute();
  overlay.show(first, map);
  assert.equal(overlay.size, 2);
  assert.ok(first.lines.every((l) => l.map === map));
  same(fits, [[{ id: "bounds" }, planner.ROUTE_FIT_PADDING]]);
  same(planner.ROUTE_FIT_PADDING, { top: 96, right: 56, bottom: 48, left: 48 }, "room for the summary card");
  const second = fakeRoute({ viewport: null });
  overlay.show(second, map);
  assert.ok(first.lines.every((l) => l.map === null), "previous route lines removed");
  assert.ok(second.lines.every((l) => l.map === map));
  assert.equal(overlay.size, 2, "no duplicate lines");
  assert.equal(fits.length, 1, "no viewport → no fit");
  overlay.clear();
  assert.ok(second.lines.every((l) => l.map === null));
  assert.equal(overlay.size, 0);
});

test("RT GeoMap: the preview hands its existing map to the editor (onMapReady); no new loader, map ID or advanced markers", () => {
  const geo = fs.readFileSync(path.join(ROOT, "src/components/drive-vision/map/geo-map.tsx"), "utf8");
  assert.match(geo, /onMapReadyRef\.current\?\.\(rt\.map\)/);
  const editor = fs.readFileSync(path.join(ROOT, "src/components/drive-vision/operations/dispatch-route-editor.tsx"), "utf8");
  assert.match(editor, /onMapReady=\{(planner\.)?setMap\}/);
  const code = (editor + geo).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /AdvancedMarkerElement|createWaypointAdvancedMarkers|mapId/);
});

// ── Dispatch payload ─────────────────────────────────────────────────────────

test("RT payload: a computed route fills routePolyline / estimatedDistanceM / estimatedDurationS with places, Place IDs and waypoints in order", async () => {
  const { planner, realm } = realmWith(BASE_LIBS);
  const om = realm.require("components/drive-vision/operations/operations-model");
  const form = {
    ...om.EMPTY_DISPATCH_FORM,
    deviceId: "1",
    driverId: "2",
    title: "Begumpet to HITEC City",
    scheduledStart: "2026-12-01T09:00",
    scheduledEnd: "2026-12-01T10:00",
    origin: "Begumpet, Hyderabad",
    destination: "HITEC City, Hyderabad",
    originPoint: { lat: 17.4448, lon: 78.4664, placeId: "ChIJ-begumpet" },
    destinationPoint: { lat: 17.4474, lon: 78.3762, placeId: "ChIJ-hitec" },
    waypoints: [{ lat: 17.4375, lon: 78.4482, address: "Ameerpet", placeId: "ChIJ-ameerpet" }],
  };
  const { estimate } = await planner.computeRouteWith({ Route: { computeRoutes: async () => ({ routes: [fakeRoute()] }) }, Place: FakePlace }, form.originPoint, form.destinationPoint, form.waypoints);
  const withRoute = { ...form, route: { ...estimate, forPlaces: om.routeSignature(form) } };
  same(om.validateDispatchForm(withRoute), {});
  const body = om.dispatchRequestBody(withRoute);
  same(
    [body.origin, body.destination, body.originLat, body.originLon, body.destinationLat, body.destinationLon, body.originPlaceId, body.destinationPlaceId],
    ["Begumpet, Hyderabad", "HITEC City, Hyderabad", 17.4448, 78.4664, 17.4474, 78.3762, "ChIJ-begumpet", "ChIJ-hitec"]
  );
  same(body.waypoints, [{ lat: 17.4375, lon: 78.4482, address: "Ameerpet", placeId: "ChIJ-ameerpet" }]);
  same([body.routePolyline, body.estimatedDistanceM, body.estimatedDurationS], [estimate.polyline, 11235, 1501]);

  // Places changed after calculation: the old route is outdated — refused by validation and never sent.
  const moved = { ...withRoute, waypoints: [...withRoute.waypoints, { lat: 17.44, lon: 78.38 }] };
  assert.equal(om.routeIsStale(moved), true);
  assert.match(om.validateDispatchForm(moved).routePolyline, /Recalculate/);
  const stale = om.dispatchRequestBody(moved);
  assert.ok(!("routePolyline" in stale) && !("estimatedDistanceM" in stale) && !("estimatedDurationS" in stale));
  // Reordering also makes it outdated; restoring the order makes it current again.
  const twoWps = { ...form, waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] };
  const sig = om.routeSignature(twoWps);
  assert.notEqual(om.routeSignature({ ...twoWps, waypoints: [...twoWps.waypoints].reverse() }), sig);
  assert.equal(om.routeIsStale({ ...twoWps, route: { ...estimate, forPlaces: sig } }), false);
});
