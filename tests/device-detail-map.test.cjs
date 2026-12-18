// Device & Assets detail: the latest reported position on the shared Google map (GeoMap), below
// "Latest reported state". Coordinates come from GET /monitor/realtime, never from the source.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRealm } = require("./helpers/load-ts.cjs");

const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const detail = read("components/drive-vision/vehicles/vehicle-detail.tsx");
const geoMap = read("components/drive-vision/map/geo-map.tsx");
const refresh = read("components/drive-vision/vehicles/use-realtime-refresh.ts");

test("detail map reuses GeoMap and the Live Monitoring position rules — no second Google Maps integration", () => {
  assert.match(detail, /import \{ GeoMap \} from "\.\.\/map\/geo-map";/);
  assert.match(detail, /checkPosition, reportAge \} from "\.\.\/monitoring\/live-fleet-model"/);
  assert.doesNotMatch(detail, /loadGoogleMaps|importLibrary|maps\.googleapis|new google\./, "map loading stays in the shared loader");
});

test("the map sits inside the Latest reported state card, after the readings, fed by the realtime state", () => {
  const card = detail.slice(detail.indexOf('title="Latest reported state"'), detail.indexOf('title="Device & SIM"'));
  assert.match(card, /<DeviceLocationMap state=\{state\} deviceId=\{id\} name=\{name\}/);
  assert.ok(card.indexOf("Raw codes (undocumented)") < card.indexOf("<DeviceLocationMap"), "below the readings");
  assert.doesNotMatch(detail, /Map view comes with live-monitoring integration/);
});

test("no hard-coded coordinates; invalid or missing positions show an empty state instead of a map", () => {
  assert.doesNotMatch(detail, /17\.76|83\.31|lat:\s*-?\d|lon:\s*-?\d/);
  assert.match(detail, /!pos\.ok \? \([\s\S]*?<EmptyState icon=\{MapPinOff\} title="Location unavailable"/);
  const realm = createRealm({ process: { env: {} } });
  const { checkPosition } = realm.require("components/drive-vision/monitoring/live-fleet-model");
  assert.equal(checkPosition({ lat: 0, lon: 0 }).ok, false);
  assert.equal(checkPosition({ lat: null, lon: 83.3 }).ok, false);
  assert.equal(checkPosition({ lat: 95, lon: 83.3 }).ok, false);
  assert.equal(checkPosition({ lat: 17.5, lon: 83.3 }).ok, true);
});

test("map controls: recenter on the device, fitted once per device so later positions don't undo manual panning", () => {
  assert.match(detail, /fitLabel="Recenter on device"/);
  assert.match(detail, /fitKey=\{deviceId\}/);
  assert.doesNotMatch(detail.slice(detail.indexOf("function DeviceLocationMap")), /focus=/, "no camera follow on each poll");
  // GeoMap: Roadmap / Satellite / Hybrid selector, zoom and fullscreen are built in; the label default is unchanged.
  assert.match(geoMap, /fitLabel = "Fit to results"/);
  assert.match(geoMap, /aria-label=\{fitLabel\} title=\{fitLabel\}/);
  assert.match(geoMap, /zoomControl: true/);
  assert.match(geoMap, /fullscreenControl: true/);
});

test("live updates: only the realtime read is re-polled, on Live Monitoring's interval, while visible and idle", () => {
  assert.match(detail, /useRealtimeRefresh\(realtimeQ, found\);/);
  assert.match(refresh, /REALTIME_POLL_MS/);
  assert.match(refresh, /document\.visibilityState === "visible" && !busy\.current/);
  assert.doesNotMatch(refresh, /WebSocket|EventSource|fleetService|alarms/);
});
