// Trip Reports: GET /api/v1/reports/trips + /reports/trips/{tripId}, the shared report document, and the PDF.
// MOCKED ONLY: the real API client runs against a stub fetch; the report fixture below is synthetic test data (not a
// production record); the PDF is rendered with the real jsPDF + AutoTable in Node. Nothing talks to the BFF.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const { createRealm } = require("./helpers/load-ts.cjs");
const { MemoryStorage, createLockManager } = require("./helpers/browser-fakes.cjs");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const same = (got, want, msg) => assert.equal(JSON.stringify(got), JSON.stringify(want), msg);
const SPEC = require(path.join(ROOT, "docs", "openapi", "api-docs-2026-11-17.json"));
const STORAGE_KEY = "safefare:session:v1";

// ── Synthetic fixtures ───────────────────────────────────────────────────────────────────────────────────────────
const LIST = {
  generatedAt: "2026-11-17T06:00:00Z",
  totals: { tripCount: 2, completedTrips: 1, inProgressTrips: 1, totalDistanceKm: 0, drivingSeconds: 5400, alertCount: 3 },
  pageNumber: 1,
  pageSize: 20,
  total: 42,
  trips: [
    { tripId: 1001, vehicleNumber: "TEST-VEH-1", deviceName: "Test device 1", driverName: "Test Driver", startTime: "2026-11-16T03:00:00Z", endTime: "2026-11-16T04:30:00Z", inProgress: false, durationSeconds: 5400, distanceKm: 0, avgSpeedKmh: null, maxSpeedKmh: 61.25, alertCount: 0 },
    { tripId: 1002, deviceName: "Test device 2", startTime: "2026-11-16T05:00:00Z", inProgress: true },
  ],
};

function fullReport() {
  return {
    generatedAt: "2026-11-17T06:00:00Z",
    options: { maxRoutePoints: 1000, speedLimitKmh: 80, idleLitresPerHour: 0.8, includeRoute: true, includeEvidence: true },
    // Every Trip Reports timestamp carries IST wall-clock digits with a "Z" (03:00Z means 3:00 AM IST), shown as received.
    trip: { tripId: 1001, startTime: "2026-11-16T03:00:00Z", endTime: "2026-11-16T04:30:00Z", inProgress: false, status: "COMPLETED", durationSeconds: 5400, drivingSeconds: 4800, idleSeconds: 0, idlePercent: 0, stopCount: 2, parkingCount: null },
    vehicle: { vehicleNumber: "TEST/VEH 1", deviceId: 7, deviceName: "Test device 1", terminalNo: "T-0001", simNumber: "SIM-SECRET-999", make: "TestMake", passengerCapacity: 40 },
    driver: { driverId: 5, name: "Test Driver With A Deliberately Very Long Name For Wrapping Checks", attribution: "ASSIGNMENT", profile: { name: "Test Driver", status: "ACTIVE", address: "ADDRESS-SECRET", icCardNo: "IC-SECRET", dateOfBirth: "1990-01-01", licence: { number: "LIC-SECRET", licenceClass: "HMV", status: "VALID", expiresOn: "2027-03-01" } }, vendorDriver: { name: "Vendor Driver", drivingLicense: "VLIC-SECRET", card: "CARD-SECRET" }, shift: { id: 9, startedAt: "2026-11-16T02:30:00Z", startOdometerKm: 1200.5 } },
    dispatch: null,
    locations: {
      start: { lat: 17.385, lon: 78.4867, label: "Test depot" },
      end: { lat: 17.44, lon: 78.35 },
      stops: [{ id: 1, stopType: "PARKING", startTime: "2026-11-16T03:30:00Z", endTime: "2026-11-16T03:40:00Z", lat: 17.4, lon: 78.4 }],
      pointCount: 5000,
      returnedPoints: 1000,
      pointsTruncated: true,
      route: Array.from({ length: 1000 }, (_, i) => ({ time: new Date(Date.UTC(2026, 10, 16, 3, 0, i)).toISOString(), lat: 17.38 + i * 1e-5, lon: 78.48 + i * 1e-5, speedKmh: i % 90, directionDeg: 90, mileageKm: 1200 + i / 100, runState: 1 })),
    },
    mileage: { recordedDistanceKm: 41.2, gpsDistanceKm: 40.9, odometerDistanceKm: 0, odometerStartKm: 1200.5, odometerEndKm: 1200.5, vendorDaily: [] },
    speed: { maxSpeedKmh: 89, avgSpeedKmh: 30.4, speedLimitKmh: 80, overspeedCount: 1, overspeedSeconds: 42, overspeeds: [{ start: "2026-11-16T03:10:00Z", end: "2026-11-16T03:10:42Z", durationSeconds: 42, maxSpeedKmh: 89, lat: 17.39, lon: 78.47 }], bands: [{ band: "60-80", seconds: 600, percent: 12.5 }] },
    safety: { score: 0, grade: "A", safetyEvents: 0 },
    alerts: { total: 2, open: 1, severe: 1, truncated: false, byType: [{ key: "OVERSPEED", label: "Overspeed", count: 1 }], items: [{ alert: { id: 501, alarmTime: "2026-11-16T03:10:05Z", alarmName: "Overspeed", severity: 1, handlingStatus: "NEW", lat: 17.39, lon: 78.47 }, evidence: [{ id: 1, mediaType: "IMAGE", url: "https://media.gpstracktech.com/e/1.jpg", status: "READY" }, { id: 2, mediaType: "VIDEO", url: "https://evil.example.org/x.mp4" }] }, { alert: { id: 502, alarmTime: "2026-11-16T03:05:00Z", alarmName: "Harsh braking", severity: 2 } }] },
    alarms: { total: 1, items: [{ alert: { id: 501, alarmTime: "2026-11-16T03:10:05Z", alarmName: "Overspeed", severity: 1 }, evidence: [{ id: 1, mediaType: "IMAGE", url: "https://media.gpstracktech.com/e/1.jpg" }] }] },
    platformAlerts: null,
    geofences: { total: 3, truncated: true, byType: { ENTER: 2, EXIT: 1 }, events: [{ geofenceName: "Test zone", eventType: "ENTER", eventTime: "2026-11-16T03:20:00Z", deviceName: "Test device 1", lat: 17.4, lon: 78.4, speedKmh: 0 }] },
    passengers: { busCapacity: 40, stopVisits: 1, maxOnboard: 0, totalBoarded: 0, totalAlighted: null, visits: [{ stopName: "Test stop", visitTime: "2026-11-16T03:35:00Z", boarded: 0, alighted: 2, actualCount: 10 }], alerts: [{ alertType: "OVER_CAPACITY", stopName: "Test stop", overCapacityBy: 0, difference: null }] },
    alcoholChecks: [{ sensorId: "ALC-1", time: "2026-11-16T02:55:00Z", rawValue: "0.000", status: "NOT_DETECTED" }],
    checklist: { id: 3, submittedAt: "2026-11-16T02:50:00Z", allPassed: false, failedCount: 1, items: '[{"name":"Tyres","passed":true},{"name":"Brakes","passed":false}]' },
    media: [{ id: 77, channel: 1, mediaType: "IMAGE", capturedAt: "2026-11-16T03:10:06Z", filePath: "/internal/storage/SECRET-PATH.jpg", previewUrl: "javascript:alert(1)" }],
    videoFiles: [{ id: 88, channel: 2, beginTime: "2026-11-16T03:09:00Z", endTime: "2026-11-16T03:11:00Z", fileSizeMb: 12.345 }],
    timeline: [
      { time: "2026-11-16T04:00:00Z", type: "TRIP_END", title: "Trip ended" },
      { time: "2026-11-16T03:00:00Z", type: "TRIP_START", title: "Trip started" },
      { time: "not-a-time", type: "NOTE", title: "Undated" },
    ],
  };
}

// ── API realm (real client, stub fetch) ──────────────────────────────────────────────────────────────────────────
function openRealm(respond = () => [200, { code: 200, msg: "Success", data: LIST, total: 42 }]) {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ accessToken: "a.b.c", tokenType: "Bearer", accessExpiresAt: Date.now() + 10 * 60_000, refreshToken: "r", refreshExpiresAt: null }));
  const calls = [];
  async function fetch(url, init = {}) {
    const u = new URL(url);
    const query = {};
    for (const k of new Set(u.searchParams.keys())) query[k] = u.searchParams.getAll(k).length > 1 ? u.searchParams.getAll(k) : u.searchParams.get(k);
    const call = { method: init.method ?? "GET", path: u.pathname, query, headers: init.headers ?? {} };
    calls.push(call);
    const [status, body] = respond(call);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }
  const sink = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, () => {}]));
  const realm = createRealm(
    { console: sink, sessionStorage: storage, navigator: { locks: createLockManager() }, fetch, AbortSignal, performance, crypto: globalThis.crypto, atob, structuredClone, URL, Response, process: { env: { NODE_ENV: "test", NEXT_PUBLIC_API_BASE_URL: "http://api.test" } } },
    { react: { useSyncExternalStore: () => undefined } }
  );
  const svc = realm.require("features/drive-vision/api/trip-report-service");
  return { calls, svc, ctx: realm.require("features/drive-vision/api/tenant-context"), model: realm.require("components/drive-vision/reports/trip-reports-model") };
}

const specOp = (p) => SPEC.paths[p].get;
const specParams = (p) => new Set(specOp(p).parameters.filter((x) => x.in === "query").map((x) => x.name));

test("TR spec: both operations exist in the saved spec with report.read; every query parameter sent is a documented one", async () => {
  for (const p of ["/api/v1/reports/trips", "/api/v1/reports/trips/{tripId}"]) assert.match(specOp(p).description, /report\.read/);
  same([specOp("/api/v1/reports/trips").operationId, specOp("/api/v1/reports/trips/{tripId}").operationId], ["trips", "trip"]);
  const { calls, svc } = openRealm((c) => [200, { code: 200, data: c.path.endsWith("/trips") ? LIST : fullReport() }]);
  await svc.tripReportService.listTrips({ from: "2026-11-10T00:00:00.000Z", to: "2026-11-17T00:00:00.000Z", driverId: 5, deviceIds: [7, 8], vehicleId: 3, groupId: 2, minDistanceKm: 0, maxDistanceKm: 50, hasAlerts: true, maxSeverity: 2, alarmTypeIds: [1, 4], keyword: "bus", idleLitresPerHour: 0.8, pageNumber: 2, pageSize: 50 });
  await svc.tripReportService.tripReport(42);
  for (const k of Object.keys(calls[0].query)) assert.ok(specParams("/api/v1/reports/trips").has(k), k);
  for (const k of Object.keys(calls[1].query)) assert.ok(specParams("/api/v1/reports/trips/{tripId}").has(k), k);
});

test("TR list API: GET /api/v1/reports/trips, ISO dates, repeated array keys, filters, paging; data.total; envelope msg", async () => {
  const { calls, svc } = openRealm();
  const res = await svc.tripReportService.listTrips({ from: "2026-11-09T18:30:00.000Z", deviceIds: [7, 8], vehicleId: 3, driverId: 5, groupId: 2, hasAlerts: false, maxSeverity: 4, pageNumber: 3, pageSize: 100 });
  const c = calls[0];
  same([c.method, c.path], ["GET", "/api/v1/reports/trips"]);
  same(c.query, { from: "2026-11-09T18:30:00.000Z", deviceIds: ["7", "8"], vehicleId: "3", driverId: "5", groupId: "2", hasAlerts: "false", maxSeverity: "4", pageNumber: "3", pageSize: "100" });
  assert.equal(c.headers.Authorization, "Bearer a.b.c", "existing auth");
  same([res.total, res.data.trips.length, res.message], [42, 2, "Success"]);
});

test("TR list API: total falls back to the envelope, then to the page; empty data is an empty list", async () => {
  let body = { code: 200, data: { trips: [{ tripId: 1 }] }, total: 9 };
  const { svc } = openRealm(() => [200, body]);
  assert.equal((await svc.tripReportService.listTrips({})).total, 9);
  body = { code: 200, data: { trips: [{ tripId: 1 }] } };
  assert.equal((await svc.tripReportService.listTrips({})).total, 1);
  body = { code: 200, data: null };
  const empty = await svc.tripReportService.listTrips({});
  same([empty.total, empty.data], [0, {}]);
});

test("TR list API: invalid paging / severity / distance never reach the server", async () => {
  const { calls, svc } = openRealm();
  for (const q of [{ pageSize: 101 }, { pageSize: 0 }, { pageNumber: 0 }, { maxSeverity: 5 }, { maxSeverity: 0 }, { minDistanceKm: -1 }, { minDistanceKm: 10, maxDistanceKm: 5 }, { idleLitresPerHour: 21 }]) {
    await assert.rejects(svc.tripReportService.listTrips(q), (e) => e.name === "RangeError", JSON.stringify(q));
  }
  assert.equal(calls.length, 0);
});

test("TR tenant: the Safe-Fare Admin's selected tenant goes as the X-Tenant-Id header only; never a tenantId query", async () => {
  const { calls, svc, ctx } = openRealm((c) => [200, { code: 200, data: c.path.endsWith("/trips") ? LIST : fullReport() }]);
  await svc.tripReportService.listTrips({});
  assert.equal(calls[0].headers["X-Tenant-Id"], undefined, "tenant user: no header (tenant from the token)");
  ctx.setTenantSelection({ tenantId: 7, code: "T7", name: "Tenant 7", header: "X-Tenant-Id" });
  await svc.tripReportService.listTrips({});
  await svc.tripReportService.tripReport(42);
  for (const c of calls.slice(1)) {
    assert.equal(c.headers["X-Tenant-Id"], "7");
    assert.equal(c.query.tenantId, undefined);
  }
  ctx.setTenantSelection(null);
});

test("TR detail API: path, includeRoute=true, maxRoutePoints=1000, includeEvidence=true; data extracted from the envelope", async () => {
  const { calls, svc } = openRealm(() => [200, { code: 200, msg: "Success", data: fullReport(), extend: { source: "LOCAL", stale: true } }]);
  const res = await svc.tripReportService.tripReport(42);
  same([calls[0].method, calls[0].path], ["GET", "/api/v1/reports/trips/42"]);
  same(calls[0].query, { includeRoute: "true", maxRoutePoints: "1000", includeEvidence: "true" });
  assert.equal(res.data.trip.tripId, 1001);
  assert.equal(res.source.stale, true, "source/stale metadata surfaced when present");
});

test("TR detail API: spec limits on maxRoutePoints / speedLimitKmh / idleLitresPerHour and tripId are enforced before sending", async () => {
  const { calls, svc } = openRealm(() => [200, { code: 200, data: {} }]);
  for (const q of [{ maxRoutePoints: 1 }, { maxRoutePoints: 5001 }, { maxRoutePoints: 2.5 }, { speedLimitKmh: 0 }, { speedLimitKmh: 301 }, { idleLitresPerHour: -0.1 }, { idleLitresPerHour: 20.5 }]) {
    await assert.rejects(svc.tripReportService.tripReport(1, q), (e) => e.name === "RangeError", JSON.stringify(q));
  }
  for (const id of [0, -1, 1.5, Number.NaN]) await assert.rejects(svc.tripReportService.tripReport(id), (e) => e.name === "RangeError");
  assert.equal(calls.length, 0);
  assert.equal(svc.validateTripReportQuery({ maxRoutePoints: 2, speedLimitKmh: 300, idleLitresPerHour: 0 }), null, "boundaries allowed");
  same((await svc.tripReportService.tripReport(1)).data, {}, "missing data → empty report object");
});

test("TR single flight: concurrent View + Download share one request; a failure is forgotten so Retry asks again; tenants don't share", async () => {
  let fail = true;
  const { calls, svc, ctx } = openRealm(() => (fail ? [503, { code: 503, msg: "Vendor unavailable", extend: { errorCode: "VENDOR_UNAVAILABLE", requestId: "req-1" } }] : [200, { code: 200, data: fullReport() }]));
  const [a, b] = [svc.loadTripReport(42), svc.loadTripReport(42)];
  assert.equal(a, b);
  await assert.rejects(a);
  assert.equal(calls.length, 1);
  fail = false;
  await svc.loadTripReport(42);
  await svc.loadTripReport(42);
  assert.equal(calls.length, 2, "retried once, then reused");
  ctx.setTenantSelection({ tenantId: 9, code: "T9", name: "Tenant 9", header: "X-Tenant-Id" });
  await svc.loadTripReport(42);
  assert.equal(calls.length, 3, "another tenant → its own request");
  ctx.setTenantSelection(null);
});

test("TR errors: each documented status maps to a clear message with the request id; no stack traces", async () => {
  const statuses = [400, 401, 403, 404, 500, 502, 503, 504];
  for (const status of statuses) {
    const { svc, model } = openRealm(() => [status, { code: status, msg: status === 400 ? "Validation failed" : "", data: null, extend: { errorCode: `E${status}`, requestId: `rid-${status}`, fieldErrors: status === 400 ? [{ field: "pageSize", message: "must be <= 100" }] : [] } }]);
    const err = await svc.tripReportService.tripReport(1).catch((e) => e);
    const d = model.describeTripReportError(err);
    assert.match(d.meta, new RegExp(`HTTP ${status} · E${status} · ref rid-${status}`), String(status));
    assert.ok(d.message.length > 10 && !/at \w+ \(|Error:/.test(d.message), `${status}: ${d.message}`);
    if (status === 400) assert.match(d.message, /Validation failed pageSize: must be <= 100/);
    if (status === 403) assert.match(d.message, /report\.read/);
    if (status === 404) assert.match(d.title, /not found/i);
    if (status === 504) assert.match(d.message, /before retrying/);
    assert.equal(d.retry, ![400, 401, 403, 404].includes(status), `retry for ${status}`);
  }
});

test("TR permission: the Reports screen (home of Trip Reports) requires report.read, the permission of both endpoints", () => {
  assert.match(read("features/drive-vision/access/access-policy.ts"), /reports: \{ audience: "all", requires: \{ anyOf: \["report\.read"\]/);
  assert.match(read("components/drive-vision/reports/reports-page.tsx"), /<TripReportsPanel \/>/);
  assert.doesNotMatch(read("components/drive-vision/reports/trip-reports-panel.tsx"), /tenantId|X-Tenant-Id/, "no tenant parameter added by the screen");
});

// ── Model ────────────────────────────────────────────────────────────────────────────────────────────────────────
const pure = createRealm({ Intl, Date, URL, TextDecoder, TextEncoder, process: { env: {} }, location: { protocol: "https:" } });
const M = () => pure.require("components/drive-vision/reports/trip-reports-model");
const S = () => pure.require("components/drive-vision/reports/trip-report-sections");

test("TR filters → query: IST inputs become UTC instants with the app's helpers; blanks omitted; status and sort never sent", () => {
  const m = M();
  const form = { ...m.defaultTripFilters(new Date("2026-11-17T06:00:00Z")), from: "2026-11-10T00:00", to: "2026-11-17T00:00", vehicleId: "3", driverId: "5", minDistanceKm: "0", maxDistanceKm: "12.5", hasAlerts: "yes", maxSeverity: "2", keyword: "  depot  " };
  same(m.tripListQuery(form, 2, 50), { pageNumber: 2, pageSize: 50, from: "2026-11-09T18:30:00.000Z", to: "2026-11-16T18:30:00.000Z", vehicleId: 3, driverId: 5, minDistanceKm: 0, maxDistanceKm: 12.5, hasAlerts: true, maxSeverity: 2, keyword: "depot" });
  const blank = m.tripListQuery({ ...form, from: "", to: "", vehicleId: "all", driverId: "all", minDistanceKm: "", maxDistanceKm: " ", hasAlerts: "any", maxSeverity: "any", keyword: "" }, 1, 20);
  same(blank, { pageNumber: 1, pageSize: 20 }, "to omitted → the API's 'now'");
  assert.equal(m.tripListQuery({ ...form, hasAlerts: "no" }, 1, 20).hasAlerts, false);
  assert.ok(!("status" in m.tripListQuery(form, 1, 20)) && !("sort" in m.tripListQuery(form, 1, 20)));
  assert.equal(m.activeFilterCount(form), 7);
});

test("TR filter validation: invalid dates, reversed range, negative or inverted distances", () => {
  const m = M();
  const now = new Date("2026-11-17T06:00:00Z");
  const base = m.defaultTripFilters(now);
  same(m.validateTripFilters(base, now), {});
  assert.ok(m.validateTripFilters({ ...base, from: "2026-11-20T00:00" }, now).from);
  assert.ok(m.validateTripFilters({ ...base, from: "2026-11-10T00:00", to: "2026-11-09T00:00" }, now).to);
  assert.ok(m.validateTripFilters({ ...base, minDistanceKm: "-1" }, now).minDistanceKm);
  assert.ok(m.validateTripFilters({ ...base, minDistanceKm: "abc" }, now).minDistanceKm);
  assert.ok(m.validateTripFilters({ ...base, minDistanceKm: "10", maxDistanceKm: "5" }, now).maxDistanceKm);
});

test("TR formatting: a real 0 stays 0; missing / null / NaN is '—'; durations readable; fixed decimals", () => {
  const m = M();
  same([m.fmtKm(0), m.fmtKm(null), m.fmtKm(undefined), m.fmtKm(Number.NaN), m.fmtKm(12.345)], ["0.0 km", "—", "—", "—", "12.3 km"]);
  same([m.fmtCount(0), m.fmtCount(null), m.fmtSpeed(61.25), m.fmtPercent(0), m.fmtLitres(1.5)], ["0", "—", "61.3 km/h", "0.0%", "1.50 L"]);
  same([m.fmtDuration(0), m.fmtDuration(42), m.fmtDuration(309), m.fmtDuration(7509), m.fmtDuration(-1), m.fmtDuration(null)], ["0 s", "42 s", "5 m 09 s", "2 h 05 m 09 s", "—", "—"]);
  same([m.fmtBool(false), m.fmtBool(null), m.tripStatusLabel(true), m.tripStatusLabel(false), m.tripStatusLabel(undefined)], ["No", "—", "In progress", "Completed", "—"]);
  same([m.formatTripReportTimestamp("2026-11-16T03:00:00Z"), m.formatTripReportTimestamp("garbage"), m.formatTripReportTimestamp(null)], ["16 Nov 2026, 3:00 AM", "—", "—"], "original digits, no conversion");
  same([m.fmtDay("2027-03-01"), m.fmtDay("2026-11-16T23:45:00Z"), m.fmtDay(""), m.fmtDay("2026-02-30")], ["1 Mar 2027", "16 Nov 2026, 11:45 PM", "—", "—"], "date-only values keep their day");
  same([m.vehicleLabel({ vehicleNumber: " AB1 " }), m.vehicleLabel({ deviceName: "Dev" }), m.vehicleLabel({ deviceId: 7 }), m.vehicleLabel({})], ["AB1", "Dev", "Device 7", "—"]);
});

test("TR summary cards come only from data.totals values that are present (0 kept, missing omitted)", () => {
  const cards = M().summaryCards(LIST.totals);
  same(cards.map((c) => [c.label, c.value]), [["Total trips", "2"], ["Completed", "1"], ["In progress", "1"], ["Total distance", "0.0 km"], ["Driving time", "1 h 30 m 00 s"], ["Total alerts", "3"]]);
  same(M().summaryCards({ tripCount: 4 }).map((c) => c.id), ["tripCount"]);
  same(M().summaryCards(null), []);
});

test("TR file name: trip id, vehicle number and generatedAt day from the response; only safe characters", () => {
  const m = M();
  assert.equal(m.tripReportFileName(fullReport(), 1), "SafeFare_Trip_Report_1001_TESTVEH1_20261117.pdf");
  assert.equal(m.tripReportFileName({ ...fullReport(), generatedAt: "2026-11-16T20:00:00Z" }, 1), "SafeFare_Trip_Report_1001_TESTVEH1_20261116.pdf", "generatedAt's own date digits, no +5:30 rollover to the 17th");
  assert.equal(m.tripReportFileName({ vehicle: { vehicleNumber: '../../etc/"passwd"\u0000<script>' } }, 55, new Date("2026-01-02T00:00:00Z")), "SafeFare_Trip_Report_55_etcpasswdscript_20260102.pdf");
  assert.equal(m.tripReportFileName({}, 9, new Date("2026-01-02T00:00:00Z")), "SafeFare_Trip_Report_9_20260102.pdf");
});

// ── Timestamps: original IST digits everywhere (formatTripReportTimestamp) ─────────────────────────────────────────
test("TR time: original date and clock digits are shown — no ±5:30, no date rollover, fractions accepted, safe fallback", () => {
  const f = M().formatTripReportTimestamp;
  same(
    ["2026-11-16T16:19:28Z", "2026-11-16T16:26:40Z", "2026-11-17T10:56:31Z", "2026-11-17T11:00:13Z"].map(f),
    ["16 Nov 2026, 4:19 PM", "16 Nov 2026, 4:26 PM", "17 Nov 2026, 10:56 AM", "17 Nov 2026, 11:00 AM"],
  );
  assert.equal(M().formatTripReportRange("2026-11-16T16:19:28Z", "2026-11-16T16:26:40Z"), "16 Nov 2026, 4:19 PM – 16 Nov 2026, 4:26 PM");
  assert.equal(M().formatTripReportRange("2026-11-16T16:19:28Z", null, true), "16 Nov 2026, 4:19 PM – in progress");
  // Neither +5:30 (UTC→IST) nor −5:30 (IST→UTC) is applied.
  assert.notEqual(f("2026-11-16T16:19:28Z"), "16 Nov 2026, 9:49 PM");
  assert.notEqual(f("2026-11-17T10:56:31Z"), "17 Nov 2026, 5:26 AM");
  // No rollover in either direction.
  same([f("2026-11-16T21:00:00Z"), f("2026-11-16T23:59:59Z"), f("2026-12-31T23:30:00Z"), f("2026-11-17T00:05:00Z"), f("2027-01-01T02:00:00Z")], ["16 Nov 2026, 9:00 PM", "16 Nov 2026, 11:59 PM", "31 Dec 2026, 11:30 PM", "17 Nov 2026, 12:05 AM", "1 Jan 2027, 2:00 AM"]);
  same([f("2026-11-17T10:56:31.5Z"), f("2026-11-17T10:56:31.123456Z"), f("2026-11-17T10:56:31.000Z"), f("2026-11-17T10:56:31"), f("2026-11-17T12:00:00Z")], ["17 Nov 2026, 10:56 AM", "17 Nov 2026, 10:56 AM", "17 Nov 2026, 10:56 AM", "17 Nov 2026, 10:56 AM", "17 Nov 2026, 12:00 PM"]);
  for (const bad of [null, undefined, "", "   ", "garbage", "2026-02-30T10:00:00Z", "2026-11-16T25:00:00Z", "2026-13-01T10:00:00Z", 1731774568000, {}]) assert.equal(f(bad), "—", String(bad));
  // The API value is not touched.
  const r = { trip: { startTime: "2026-11-17T10:56:31Z", endTime: "2026-11-17T11:00:13Z" } };
  const before = JSON.stringify(r);
  S().buildReportDocument(r, CTX);
  assert.equal(JSON.stringify(r), before);
});

test("TR time: identical output in every browser/system time zone", () => {
  const { spawnSync } = require("child_process");
  const script = `const { createRealm } = require(${JSON.stringify(path.join(__dirname, "helpers", "load-ts.cjs"))});
    const m = createRealm({ Intl, Date, URL, process: { env: {} } }).require("components/drive-vision/reports/trip-reports-model");
    process.stdout.write([m.formatTripReportRange("2026-11-16T16:19:28Z", "2026-11-16T16:26:40Z"), m.formatTripReportTimestamp("2026-11-17T10:56:31.250Z"), m.formatTripReportTimestamp("2026-11-16T23:59:59Z")].join(" | "));`;
  const outputs = ["UTC", "America/Los_Angeles", "Asia/Kolkata", "Pacific/Kiritimati", "Pacific/Pago_Pago"].map((TZ) => spawnSync(process.execPath, ["-e", script], { env: { ...process.env, TZ }, encoding: "utf8" }).stdout);
  same(outputs, Array(5).fill("16 Nov 2026, 4:19 PM – 16 Nov 2026, 4:26 PM | 17 Nov 2026, 10:56 AM | 16 Nov 2026, 11:59 PM"));
});

test("TR time: one formatter for the whole feature — no Date-based or converting time formatter in the Trip Reports files", () => {
  const panel = read("components/drive-vision/reports/trip-reports-panel.tsx");
  assert.match(panel, /formatTripReportTimestamp\(r\.startTime\)/);
  assert.match(panel, /formatTripReportTimestamp\(r\.endTime\)/);
  const sections = read("components/drive-vision/reports/trip-report-sections.ts");
  const model = read("components/drive-vision/reports/trip-reports-model.ts");
  const pdf = read("components/drive-vision/reports/trip-report-pdf.ts");
  for (const [name, src] of [["panel", panel], ["sections", sections], ["model", model], ["pdf", pdf]]) {
    assert.doesNotMatch(src, /fmtDateTime|formatDate\(|formatTime(WithSeconds)?\(|toLocale(Date|Time)?String\(\s*["']?en-IN|timeZone:/, `${name}: no converting date formatter`);
  }
  // Every date-time cell in the document builder goes through the shared formatter (imported as ts).
  assert.match(sections, /formatTripReportTimestamp as ts/);
  assert.doesNotMatch(sections, /Date\.parse|new Date\(/, "sections never parse a timestamp as an instant");
});

// ── Report document ──────────────────────────────────────────────────────────────────────────────────────────────
const CTX = { hosts: ["gpstracktech.com"], pageProtocol: "https:" };
const docText = (d) => JSON.stringify(d);
const section = (d, id) => d.sections.find((s) => s.id === id);
const blocksOf = (d, id) => section(d, id)?.blocks ?? [];
const allFieldLabels = (d) => d.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === "fields" ? b.rows.map((r) => r[0]) : b.kind === "cards" ? b.items.map((c) => c.label) : [])));

test("TR document: header identity once, sections lettered in order, optional empty sections hidden", () => {
  const d = S().buildReportDocument(fullReport(), CTX);
  assert.equal(d.header.title, "SAFEFARE AI — TRIP REPORT");
  same([d.header.tripId, d.header.vehicle, d.header.generatedAt], ["1001", "TEST/VEH 1 (Test device 1)", "17 Nov 2026, 6:00 AM"], "generatedAt as received");
  assert.equal(d.header.period, "16 Nov 2026, 3:00 AM – 16 Nov 2026, 4:30 AM", "original digits, no conversion");
  same(d.sections.map((s) => s.id), ["overview", "journey", "vehicle-driver", "mileage", "speed", "safety", "events", "geofence-passengers", "compliance"], "dispatch hidden (null)");
  same(d.sections.map((s) => s.letter).join(""), "ABCDEFGHI", "no gaps in lettering");
  const minimal = S().buildReportDocument({ trip: { tripId: 5 } }, CTX);
  same(minimal.sections.map((s) => s.id), ["overview", "journey", "compliance"], "no empty mileage / speed / safety / geofence / passenger pages");
});

test("TR document: no duplicated Trip ID, status, timestamps, speed limit, idle fuel rate, vehicle/device or driver names", () => {
  const d = S().buildReportDocument(fullReport(), CTX);
  const labels = allFieldLabels(d);
  for (const dup of ["Trip ID", "Start", "End", "Status (server)", "In progress", "Vehicle number", "Name"]) assert.ok(!labels.includes(dup), `no "${dup}" field (header/cards only)`);
  assert.equal(labels.filter((l) => l === "Status").length, 1, "status once (overview card)");
  assert.equal(labels.filter((l) => /speed limit/i.test(l)).length, 1, "speed limit only in Speed");
  assert.ok(section(d, "speed").blocks[0].items.some((c) => c.label === "Speed limit (configured)"));
  const text = docText(d);
  assert.equal((text.match(/0\.80 L\/h/g) ?? []).length, 1, "idle fuel rate only once (Mileage)");
  assert.match(docText(section(d, "mileage")), /0\.80 L\/h/);
  const same1 = S().buildReportDocument({ vehicle: { vehicleNumber: "AB 1", deviceName: "ab 1" }, driver: { name: "Ravi K", vendorDriver: { name: "ravi  k" } } }, CTX);
  assert.equal(same1.header.vehicle, "AB 1", "identical vehicle number and device name shown once");
  assert.ok(!allFieldLabels(same1).includes("Device") && !allFieldLabels(same1).includes("Vendor-recorded driver"), "identical names not repeated");
  const vd = section(d, "vehicle-driver");
  assert.ok(vd.blocks.some((b) => b.kind === "fields" && b.rows.some(([k, v]) => k === "Vendor-recorded driver" && v === "Vendor Driver")), "different vendor driver shown");
  assert.match(docText(vd), /differs from the assigned driver/);
  assert.ok(!d.sections.some((s) => s.id === "timeline"), "no separate timeline section");
  assert.equal(d.sections.flatMap((s) => s.blocks).filter((b) => b.kind === "table" && b.title === "Evidence index").length, 1, "evidence index once");
});

test("TR document: private fields are never included (SIM, address, IC card, DOB, licence numbers, vendor card, media file path)", () => {
  const text = docText(S().buildReportDocument(fullReport(), CTX));
  for (const secret of ["SIM-SECRET", "ADDRESS-SECRET", "IC-SECRET", "1990-01-01", "LIC-SECRET", "VLIC-SECRET", "CARD-SECRET", "SECRET-PATH", "javascript:"]) assert.ok(!text.includes(secret), secret);
});

test("TR document: no fake values — zeros kept, missing omitted, distances kept separate, no fuel cost", () => {
  const d = S().buildReportDocument(fullReport(), CTX);
  const ov = Object.fromEntries(section(d, "overview").blocks[0].items.map((i) => [i.label, i.value]));
  same([ov.Status, ov.Idle, ov["Safety score"], ov["Distance (recorded)"]], ["Completed", "0 s", "0.0", "41.2 km"], "real zeros");
  const safety = blocksOf(d, "safety")[0];
  same([safety.score, safety.grade, safety.rating], ["0.0", "A", "—"], "score 0 is the server's; rating not invented");
  assert.ok(!safety.items.some((c) => c.label === "Penalty points"), "missing value omitted");
  const mil = docText(section(d, "mileage"));
  for (const v of ["Recorded distance", "GPS distance", "Odometer distance"]) assert.ok(mil.includes(v), v);
  assert.doesNotMatch(mil, /"Fuel cost"|₹|\bRs\b|\bINR\b/);
  assert.ok(!mil.includes("Est. idle fuel"), "idle fuel card only when supplied");
  const pax = blocksOf(d, "geofence-passengers").find((b) => b.kind === "cards" && b.items.some((c) => c.label === "Bus capacity"));
  same(pax.items.map((c) => [c.label, c.value]), [["Bus capacity", "40"], ["Stop visits", "1"], ["Max on board", "0"], ["Boarded", "0"]], "alighted (null) omitted, zeros kept");
});

test("TR document: inconsistent mileage values are shown as supplied and flagged, never corrected", () => {
  const r = fullReport();
  r.mileage = { recordedDistanceKm: 41.2, gpsDistanceKm: 12.0, odometerStartKm: 1200.5, odometerEndKm: 1300.5, odometerDistanceKm: 41.2 };
  const notes = S().mileageConsistencyNotes(r);
  assert.ok(notes.some((n) => /1,200\.5 km → 1,300\.5 km do not match the reported odometer distance 41\.2 km/.test(n)));
  assert.ok(notes.some((n) => /recorded distance \(41\.2 km\) and GPS distance \(12\.0 km\) differ/.test(n)));
  r.locations.route = r.locations.route.map((p, i) => ({ ...p, mileageKm: 1200500 + i }));
  assert.ok(S().mileageConsistencyNotes(r).some((n) => /different scale from the odometer/.test(n)), "metres-vs-km style mismatch flagged");
  const d = S().buildReportDocument(r, CTX);
  assert.match(docText(section(d, "mileage")), /flagged for backend validation/);
  assert.match(docText(section(d, "mileage")), /"Odometer at end","1,300\.5 km"/, "value unchanged");
  same(S().mileageConsistencyNotes({ mileage: { recordedDistanceKm: 41.2, gpsDistanceKm: 40.9, odometerStartKm: 100, odometerEndKm: 141.2, odometerDistanceKm: 41.2 } }), [], "consistent data → no flag");
});

test("TR document: journey shows map plan + route summary, never a GPS point table; missing route says so", () => {
  const d = S().buildReportDocument(fullReport(), CTX);
  const j = section(d, "journey");
  assert.equal(j.blocks[0].kind, "map");
  assert.ok(j.blocks[0].plan && j.blocks[0].plan.meta.validPoints === 1000);
  assert.ok(!docText(d).includes("Route points") && !j.blocks.some((b) => b.kind === "table" && b.columns.includes("Latitude")), "no raw GPS table");
  assert.match(docText(j), /Partial route: the server returned 1,000 of 5,000 recorded points/);
  assert.match(docText(j), /"Map geometry points","1,000"/);
  const none = S().buildReportDocument({ locations: { start: { lat: 17.3, lon: 78.4 }, end: { lat: 17.5, lon: 78.6 }, route: [] } }, CTX);
  const mb = section(none, "journey").blocks[0];
  same([mb.plan, mb.unavailable], [null, "GPS route data is unavailable for this trip."], "start/end alone never become a drawn route");
});

test("TR events: one chronological list — trip start/end, alerts once with their sections, timeline entries not repeating alerts", () => {
  const r = fullReport();
  r.timeline = [
    { time: "2026-11-16T03:00:00Z", type: "TRIP_START", title: "Trip started" },
    { time: "2026-11-16T03:10:05Z", type: "ALERT", title: "Overspeed", refId: 501 },
    { time: "2026-11-16T03:05:00Z", type: "ALERT", title: "Harsh braking" },
    { time: "2026-11-16T03:20:00Z", type: "GEOFENCE", title: "Entered zone", lat: 17.4, lon: 78.4 },
    { time: "2026-11-16T04:30:00Z", type: "TRIP_END", title: "Trip ended" },
  ];
  const list = S().buildEventList(r);
  same(list.map((e) => e.title), ["Trip started", "Harsh braking", "Overspeed", "Entered zone", "Trip ended"]);
  same(list.map((e) => e.sources), ["Trip", "Alerts", "Alerts, Alarms", "Timeline", "Trip"]);
  same(list.map((e) => e.mapLabel), ["S", "", "1", "2", "E"], "numbered like the map markers; no coordinates → no number");
  assert.equal(list[2].evidence, "2", "evidence merged by id across sections");
  // Fallback identity when ids are missing: time + name + coordinates.
  const noIds = { alerts: { items: [{ alert: { alarmTime: "2026-11-16T03:00:00Z", alarmName: "X", lat: 1, lon: 2 } }] }, alarms: { items: [{ alert: { alarmTime: "2026-11-16T03:00:00Z", alarmName: "x", lat: 1, lon: 2 } }] } };
  same(S().buildEventList(noIds).map((e) => e.sources), ["Alerts, Alarms"]);
  same(S().alertIdentity({}), null);
});

test("TR events: server totals per section preserved and never summed; truncation stated", () => {
  const r = fullReport();
  r.alarms.truncated = true;
  const ev = section(S().buildReportDocument(r, CTX), "events");
  same(ev.blocks[0].rows.map((x) => [x[0], x[1]]), [["Alerts", "2"], ["Alarms", "1"]]);
  assert.match(ev.blocks[0].note, /not added together/);
  assert.match(docText(ev), /truncated the event list for Alarms/);
  assert.ok(!docText(ev).includes('"3"'), "no combined 3");
});

test("TR compliance: compact status summary distinguishes not included / not recorded / pending; links only for approved hosts", () => {
  const d = S().buildReportDocument(fullReport(), CTX);
  const c = section(d, "compliance");
  const summary = Object.fromEntries(c.blocks[0].rows);
  same(summary["Alcohol checks"], "1 not detected");
  same(summary["Driver checklist"], "Submitted · 1 item(s) failed");
  assert.match(summary["Alert evidence"], /^2 item\(s\): 1 ready, 1 status not reported$/);
  same(summary["Trip media (images)"], "1 item(s)");
  const ev = c.blocks.find((b) => b.title === "Evidence index");
  same(ev.rows[0][7], { text: "Open evidence", url: "https://media.gpstracktech.com/e/1.jpg" });
  assert.equal(ev.rows[1][7], "Link not approved");
  assert.equal(c.blocks.find((b) => b.title === "Trip media").rows[0][6], "Link not approved", "javascript: preview refused");
  const r = fullReport();
  r.media = [];
  r.alerts.items[0].evidence[1].status = "PENDING";
  const c2 = section(S().buildReportDocument(r, CTX), "compliance");
  const s2 = Object.fromEntries(c2.blocks[0].rows);
  same(s2["Trip media (images)"], "No trip-level media recorded");
  assert.match(s2["Alert evidence"], /1 pending/);
  assert.match(c2.blocks[0].note, /trip-level media list is a separate, empty list/, "alert evidence vs empty trip media explained");
  const none = Object.fromEntries(section(S().buildReportDocument({}, CTX), "compliance").blocks[0].rows);
  same([none["Alcohol checks"], none["Driver checklist"], none["Alert evidence"], none["Trip media (images)"]], ["Not included in this report", "No checklist submitted", "Not included in this report", "Not included in this report"]);
  same(S().checklistItemsBlock("Tyres OK; brakes worn"), { kind: "text", label: "Checklist items (as sent)", text: "Tyres OK; brakes worn" });
  same(S().checklistItemsBlock('["Tyres","Lights"]').rows, [["1", "Tyres"], ["2", "Lights"]]);
});

test("TR document: empty arrays and nulls never crash and never invent rows", () => {
  const r = { trip: { tripId: 1 }, locations: { route: [], stops: [] }, alerts: { total: 0, items: [] }, geofences: { total: 0, events: [] }, passengers: { visits: [] }, alcoholChecks: [], media: [], videoFiles: [], timeline: [] };
  const d = S().buildReportDocument(r, CTX);
  same(d.sections.map((s) => s.id), ["overview", "journey", "events", "compliance"], "empty geofence / passenger data hidden");
  assert.equal(Object.fromEntries(section(d, "compliance").blocks[0].rows)["Alcohol checks"], "No checks recorded for this trip");
});

// ── PDF ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const { jsPDF } = require("jspdf");
const { autoTable } = require("jspdf-autotable");
const zlib = require("zlib");
class UncompressedPdf extends jsPDF {
  constructor(o) {
    super({ ...o, compress: false });
  }
}
const P = () => pure.require("components/drive-vision/reports/trip-report-pdf");
const render = (report, mapImage = null) => P().renderTripReportPdf(S().buildReportDocument(report, CTX), { jsPDF: UncompressedPdf, autoTable }, mapImage);
const pdfString = (doc) => Buffer.from(doc.output("arraybuffer")).toString("latin1");
/** A real (tiny, solid) PNG, standing in for the Static Maps response. Not a map. */
function testPng(w = 64, h = 36) {
  const crc = (buf) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 200)])));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

test("TR PDF: A4 portrait, branded title, lettered headings, Page X of Y on every page, Trip ID once outside the running header", () => {
  const doc = render(fullReport(), { bytes: testPng() });
  const pages = doc.getNumberOfPages();
  const size = doc.internal.pageSize;
  same([Math.round(size.getWidth()), Math.round(size.getHeight())], [210, 297]);
  const s = pdfString(doc);
  assert.ok(s.includes("(SAFEFARE AI \x97 TRIP REPORT)"), "title with a real em dash");
  for (const h of ["Trip overview", "Journey & route", "Vehicle & driver", "Mileage & fuel", "Speed & driving analysis", "Safety summary", "Alerts, incidents & events", "Geofence & passenger details", "Compliance & evidence"]) assert.ok(s.includes(`(${h})`), h);
  for (let p = 1; p <= pages; p++) assert.ok(s.includes(`(Page ${p} of ${pages})`), `page ${p}`);
  assert.equal((s.match(/\(1001\) Tj/g) ?? []).length, 1, "Trip ID value printed once in the body (identity strip)");
  assert.equal((s.match(/speed limit/gi) ?? []).length, 1, "speed limit once");
  for (const v of ["41.2 km", "89.0 km/h", "Open evidence", "Open this area in Google Maps", "Map data \xa9 Google"]) assert.ok(s.includes(v), v);
  assert.ok(!s.includes("SIM-SECRET") && !s.includes("SECRET-PATH") && !s.includes("Latitude"), "no private fields, no GPS table");
  assert.match(s, /\/URI \(https:\/\/www\.google\.com\/maps\/@\?api=1&map_action=map&center=/, "clickable Google Maps area link");
  assert.ok(!/key=/.test(s), "the Static Maps key never appears in the PDF");
  assert.match(s, /\/Subtype \/Image/, "map image embedded");
});

test("TR PDF: without a map image the report says why and draws no route; without a route it says GPS data is unavailable", () => {
  const map = pure.require("components/drive-vision/reports/trip-route-map");
  const s = pdfString(render(fullReport(), { error: new map.MapImageError("cors", "x") }));
  assert.ok(s.includes("Route map not included"));
  assert.ok(s.includes("The browser blocked the Google Maps image request"));
  assert.doesNotMatch(s, /\/Subtype \/Image/);
  assert.ok(!s.includes("(Recorded GPS route)"), "no legend for a map that isn't there");
  const r = fullReport();
  r.locations.route = [];
  const s2 = pdfString(render(r));
  assert.ok(s2.includes("GPS route data is unavailable for this trip."));
  assert.ok(!s2.includes("Open this area in Google Maps"));
});

test("TR PDF: long event lists span pages with repeated headers; rows and text are not truncated", () => {
  const r = fullReport();
  r.timeline = Array.from({ length: 300 }, (_, i) => ({ time: new Date(Date.UTC(2026, 10, 16, 3, 0, i)).toISOString(), type: "EVENT", title: `Event ${i}`, detail: `Detail ${"lorem ipsum ".repeat(i % 7 === 0 ? 30 : 2)}`, severity: 3 }));
  r.checklist.note = "word ".repeat(400);
  const s = pdfString(render(r));
  assert.ok((s.match(/\(Source\) Tj/g) ?? []).length >= 3, "event list header repeated");
  assert.ok(s.includes("Event 299"), "last row present");
});

test("TR PDF text safety: control characters, unsupported symbols and markup are made safe", () => {
  const { pdfText } = P();
  assert.equal(pdfText("a\u0000b\nc\td"), "a b c d");
  assert.equal(pdfText("≤ 80 → ₹"), "<= 80 to Rs");
  assert.equal(pdfText("Café — “ok” …"), "Café — “ok” …");
  assert.equal(pdfText("日本"), "??");
  const doc = render({ ...fullReport(), driver: { name: "<b>(x)</b> \\ y" } });
  assert.ok(pdfString(doc).includes("(<b>\\(x\\)</b> \\\\ y)"), "parentheses and backslash escaped as PDF string data");
});

test("TR PDF download: map fetched and embedded; Static Maps failures still give a complete PDF; a failing render downloads nothing", async () => {
  const dom = new JSDOM("<!doctype html><body></body>");
  let clicked = 0;
  dom.window.HTMLAnchorElement.prototype.click = () => clicked++;
  // Host Uint8Array/ArrayBuffer: jsPDF (host realm) checks image bytes with instanceof; in a browser they're the same realm.
  const browser = createRealm({ window: dom.window, document: dom.window.document, Blob, AbortSignal, Response, Uint8Array, ArrayBuffer, URL: Object.assign(Object.create(URL), { createObjectURL: () => "blob:x", revokeObjectURL() {} }), TextDecoder, TextEncoder, Intl, Date, setTimeout, process: { env: {} }, location: { protocol: "https:" } });
  const pdf = browser.require("components/drive-vision/reports/trip-report-pdf");
  const libs = { jsPDF: UncompressedPdf, autoTable };
  const config = { enabled: true, apiKey: "test-placeholder-not-a-key" };
  const requested = [];
  const ok = async (url) => (requested.push(url), new Response(testPng(), { status: 200, headers: { "content-type": "image/png" } }));
  const res = await pdf.downloadTripReportPdf(fullReport(), 1001, { ctx: CTX, libs, config, fetchImpl: ok });
  same([res.name, res.map, clicked], ["SafeFare_Trip_Report_1001_TESTVEH1_20261117.pdf", "embedded", 1]);
  assert.equal(requested.length, 1);
  assert.match(requested[0], /^https:\/\/maps\.googleapis\.com\/maps\/api\/staticmap\?size=640x360&scale=2&maptype=roadmap&format=png/);
  for (const [name, impl, want] of [
    ["cors", async () => { throw new TypeError("Failed to fetch"); }, /browser blocked/],
    ["403", async () => new Response("denied", { status: 403, headers: { "content-type": "text/plain" } }), /HTTP 403/],
    ["not png", async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }), /did not return an image/],
  ]) {
    const r = await pdf.downloadTripReportPdf(fullReport(), 1001, { ctx: CTX, libs, config, fetchImpl: impl });
    assert.equal(r.map, "not-included", name);
    assert.match(r.mapMessage, want, name);
  }
  const off = await pdf.downloadTripReportPdf(fullReport(), 1001, { ctx: CTX, libs, config: { enabled: false, reason: "disabled" }, fetchImpl: async () => assert.fail("no request when disabled") });
  assert.equal(off.map, "not-included");
  const before = clicked;
  await assert.rejects(pdf.downloadTripReportPdf(fullReport(), 1001, { ctx: CTX, libs: { jsPDF: UncompressedPdf, autoTable: () => { throw new Error("boom"); } }, config, fetchImpl: ok }), /boom/);
  assert.equal(clicked, before, "nothing downloaded");
  assert.throws(() => P().assertCompletePdf(new TextEncoder().encode("%PDF-1.3 truncated").buffer), /incomplete/);
});

test("TR PDF loading: jsPDF is imported only on demand (no static import in the screen, panel or renderer)", () => {
  for (const f of ["reports/reports-page.tsx", "reports/trip-reports-panel.tsx", "reports/trip-report-pdf.ts", "reports/trip-report-sections.ts", "reports/trip-route-map.ts"]) {
    assert.doesNotMatch(read(`components/drive-vision/${f}`), /^import (?!type)[^;]*from "jspdf/m, f);
  }
  assert.match(read("components/drive-vision/reports/trip-report-pdf.ts"), /import\("jspdf"\), import\("jspdf-autotable"\)/);
  assert.match(read("components/drive-vision/reports/trip-reports-panel.tsx"), /await import\("\.\/trip-report-pdf"\)/);
});

// ── Screen (jsdom, stub services) ────────────────────────────────────────────────────────────────────────────────
// ── Trip 686 (synthetic fixture in the shape of the Trip 686 report; values are test data, not production data) ──
function trip686() {
  const img = { id: 6861, mediaType: "IMAGE", channel: 1, url: "https://media.gpstracktech.com/e/6861.jpg", status: "READY", storedAt: "2026-11-17T10:58:09Z", createdAt: "2026-11-17T10:58:03.120Z" };
  const vid = { id: 6862, mediaType: "VIDEO", channel: 2, url: "https://media.gpstracktech.com/e/6862.mp4", status: "READY", durationMs: 10000, storedAt: "2026-11-17T10:58:41Z", createdAt: "2026-11-17T10:58:04Z" };
  const img2 = { id: 6863, mediaType: "IMAGE", channel: 1, url: "https://media.gpstracktech.com/e/6863.jpg", status: "PENDING", createdAt: "2026-11-17T10:59:46Z" };
  const distraction = { id: 9001, alarmTime: "2026-11-17T10:58:02.513Z", endedAt: "2026-11-17T10:58:20Z", handledAt: "2026-11-17T11:02:00Z", alarmName: "Driver distraction", severity: 2, lat: 17.3851, lon: 78.4865 };
  const overspeed = { id: 9002, alarmTime: "2026-11-17T10:59:45Z", alarmName: "Overspeed", severity: 1, speedKmh: 72, lat: 17.3862, lon: 78.4851 };
  return {
    generatedAt: "2026-11-17T11:05:44.902Z",
    trip: { tripId: 686, startTime: "2026-11-17T10:56:31Z", endTime: "2026-11-17T11:00:13Z", createdAt: "2026-11-17T10:56:35Z", inProgress: false, durationSeconds: 222 },
    vehicle: { vehicleNumber: "TEST-686", insuranceDueAt: "2027-03-31T00:00:00Z", maintenanceDueAt: "2026-12-01T09:30:00Z", serviceExpiresAt: "2027-11-16T23:45:00Z" },
    driver: { name: "Test Driver 686" },
    locations: {
      route: Array.from({ length: 12 }, (_, i) => ({ time: `2026-11-17T10:${String(56 + Math.floor((31 + i * 20) / 60)).padStart(2, "0")}:${String((31 + i * 20) % 60).padStart(2, "0")}Z`, lat: 17.385 + i * 0.0002, lon: 78.4867 - i * 0.0003 })),
      pointCount: 12,
      returnedPoints: 12,
      pointsTruncated: false,
    },
    alerts: { total: 1, items: [{ alert: distraction, evidence: [img, vid] }] },
    alarms: { total: 1, items: [{ alert: distraction, evidence: [img, vid] }] },
    platformAlerts: { total: 1, items: [{ alert: overspeed, evidence: [img2] }] },
    geofences: { total: 1, events: [{ geofenceName: "Test depot", eventType: "EXIT", eventTime: "2026-11-17T10:57:10Z", lat: 17.3852, lon: 78.4866 }] },
    checklist: { id: 68, submittedAt: "2026-11-17T10:50:12Z", allPassed: true, failedCount: 0, items: "[]" },
    timeline: [
      { time: "2026-11-17T10:56:31Z", type: "TRIP_START", title: "Trip started" },
      { time: "2026-11-17T10:57:10Z", type: "GEOFENCE", title: "Left Test depot", lat: 17.3852, lon: 78.4866 },
      { time: "2026-11-17T10:58:02.513Z", type: "ALERT", title: "Driver distraction", refId: 9001 },
      { time: "2026-11-17T11:00:13Z", type: "TRIP_END", title: "Trip ended" },
    ],
  };
}

test("TR Trip 686: grid, View Report, Evidence Index, event timeline and PDF show the same original timestamps", () => {
  const r = trip686();
  const raw = JSON.stringify(r);
  const f = M().formatTripReportTimestamp;
  // Grid cells (the panel calls formatTripReportTimestamp(r.startTime / r.endTime); asserted in "TR time: one formatter").
  same([f(r.trip.startTime), f(r.trip.endTime)], ["17 Nov 2026, 10:56 AM", "17 Nov 2026, 11:00 AM"]);
  // View Report and PDF share this document.
  const d = S().buildReportDocument(r, CTX);
  same([d.header.period, d.header.generatedAt], ["17 Nov 2026, 10:56 AM – 17 Nov 2026, 11:00 AM", "17 Nov 2026, 11:05 AM"]);
  same(
    d.events.map((e) => [e.time, e.title]),
    [
      ["17 Nov 2026, 10:56 AM", "Trip started"],
      ["17 Nov 2026, 10:57 AM", "Left Test depot"],
      ["17 Nov 2026, 10:58 AM", "Driver distraction"],
      ["17 Nov 2026, 10:59 AM", "Overspeed"],
      ["17 Nov 2026, 11:00 AM", "Trip ended"],
    ],
    "event timeline: original times, chronological, trip start/end and the referenced alert not repeated",
  );
  const tables = d.sections.flatMap((s) => s.blocks).filter((b) => b.kind === "table");
  const ev = tables.find((b) => b.title === "Evidence index");
  same(
    ev.rows.map((row) => [row[0], row[1], row[2]]),
    [
      ["Driver distraction", "17 Nov 2026, 10:58 AM", "IMAGE"],
      ["Driver distraction", "17 Nov 2026, 10:58 AM", "VIDEO"],
      ["Overspeed", "17 Nov 2026, 10:59 AM", "IMAGE"],
    ],
    "every evidence record once (IMAGE and VIDEO separately); Alert time = the parent alert's alarmTime",
  );
  const fields = Object.fromEntries(d.sections.flatMap((s) => s.blocks).flatMap((b) => (b.kind === "fields" ? b.rows : [])));
  same([fields["Insurance due"], fields["Maintenance due"], fields["Service expires"], fields["Checklist submitted"]], ["31 Mar 2027, 12:00 AM", "1 Dec 2026, 9:30 AM", "16 Nov 2027, 11:45 PM", "17 Nov 2026, 10:50 AM"]);
  same(tables.find((b) => b.columns[0] === "Time" && b.columns.includes("Geofence"))?.rows[0][0], "17 Nov 2026, 10:57 AM");
  // Nowhere a shifted value: 10:56 ± 5:30 = 4:26 PM / 5:26 AM; 11:00 ± 5:30 = 4:30 PM / 5:30 AM.
  const text = JSON.stringify(d);
  for (const shifted of ["4:26 PM", "5:26 AM", "4:30 PM", "5:30 AM", "4:28 PM", "5:28 AM", "18 Nov 2026"]) assert.ok(!text.includes(shifted), shifted);
  // PDF: the same strings are drawn.
  const pdf = pdfString(P().renderTripReportPdf(d, { jsPDF: UncompressedPdf, autoTable }, null));
  for (const shown of ["10:56 AM", "11:00 AM", "10:57 AM", "10:58 AM", "10:59 AM", "10:50 AM", "11:05 AM", "17 Nov 2026"]) assert.ok(pdf.includes(shown), `PDF shows ${shown}`);
  for (const shifted of ["4:26 PM", "5:26 AM", "4:30 PM", "5:30 AM", "18 Nov 2026"]) assert.ok(!pdf.includes(shifted), `PDF never shows ${shifted}`);
  assert.equal(JSON.stringify(r), raw, "API response not mutated");
});

test("TR screen: totals cards, rows with missing values as '—', View fetches on click only, Download is single-flight per row", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/drive-vision/reports", pretendToBeVisual: true });
  const { window } = dom;
  for (const key of ["window", "document", "HTMLElement", "Element", "Node", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Event", "DocumentFragment", "navigator"]) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? window : window[key], configurable: true, writable: true });
  }
  for (const key of Object.getOwnPropertyNames(window)) {
    if (/^(HTML|SVG|Mouse|Keyboard|Pointer|Focus|Custom|UI|Input)\w*$/.test(key) && !(key in globalThis)) Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  }
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require("react");
  const { act } = React;
  const { createRoot } = require("react-dom/client");

  const listCalls = [];
  const reportCalls = [];
  const downloads = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const stubs = {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "@/features/drive-vision/access/use-access": { useAccess: () => ({ screens: new Set(["vehicleRegistry", "drivers"]) }) },
    "@/features/drive-vision/api/trip-report-service": {
      tripReportService: { listTrips: async (q) => (listCalls.push(q), { data: LIST, total: 42, source: null, message: "Success" }) },
      loadTripReport: (id) => (reportCalls.push(id), gate.then(() => ({ data: fullReport(), source: null }))),
    },
    "@/features/drive-vision/api/vehicle-registry-service": { vehicleRegistryService: { listAllVehicles: async () => ({ items: [{ id: 3, vehicleNumber: "TEST-VEH-1" }], total: 1 }) } },
    "@/features/drive-vision/api/operations-service": { operationsService: { listDrivers: async () => ({ items: [{ id: 5, name: "Test Driver" }], total: 1 }) } },
    "@/features/drive-vision/api/fleet-service": { collectPages: async (f) => ({ ...(await f(1)), truncated: false }) },
    // Drawer shell (Radix + motion) stubbed: this test checks what the drawer shows, not its animation.
    "../shared/slide-over-panel": { SlideOverPanel: ({ open, title, children }) => (open ? React.createElement("section", { "data-drawer": "" }, title, children) : null) },
    "../map/geo-map": { GeoMap: () => React.createElement("div", { "data-map": "" }) },
    "./trip-report-pdf": { downloadTripReportPdf: async (report, id) => (downloads.push(id), { name: `SafeFare_Trip_Report_${id}.pdf`, map: "embedded", mapMessage: null }) },
  };
  const modules = new Proxy(stubs, {
    getOwnPropertyDescriptor(target, spec) {
      if (Object.hasOwn(target, spec)) return Object.getOwnPropertyDescriptor(target, spec);
      if (typeof spec === "string" && !spec.startsWith(".") && !spec.startsWith("@/")) {
        target[spec] = require(spec);
        return Object.getOwnPropertyDescriptor(target, spec);
      }
      return undefined;
    },
  });
  const ui = createRealm({ window, document: window.document, HTMLElement: window.HTMLElement, navigator: window.navigator, ResizeObserver: globalThis.ResizeObserver, Intl, Date, URL, URLSearchParams, process: { env: { NODE_ENV: "test" } }, location: window.location, console: { ...console, error() {}, warn() {} } }, modules);
  const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
  };
  const host = window.document.body.appendChild(window.document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(React.createElement(ui.require("components/drive-vision/reports/trip-reports-panel").TripReportsPanel)));
    await settle();
    assert.equal(listCalls.length, 1, "one list request on open");
    same([listCalls[0].pageNumber, listCalls[0].pageSize], [1, 20]);
    assert.ok(listCalls[0].from && !listCalls[0].to, "default: last 7 days, open-ended");
    assert.equal(reportCalls.length, 0, "no per-trip report requested on open");
    same([...host.querySelectorAll("[data-summary]")].map((c) => c.getAttribute("data-summary")), ["tripCount", "completedTrips", "inProgressTrips", "totalDistanceKm", "drivingSeconds", "alertCount"]);
    const rows = [...host.querySelectorAll("tbody tr")];
    assert.equal(rows.length, 2);
    assert.ok(rows[0].textContent.includes("0.0 km"), "real zero distance");
    assert.ok(rows[0].textContent.includes("16 Nov 2026, 3:00 AM") && rows[0].textContent.includes("16 Nov 2026, 4:30 AM"), "grid start/end: IST wall clock from the API digits (03:00Z / 04:30Z), no +5:30");
    assert.ok(!rows[0].textContent.includes("8:30"), "not shifted");
    assert.ok(rows[0].textContent.includes("—"), "missing avg speed as dash");
    assert.ok(rows[1].textContent.includes("In progress"));
    assert.ok(host.textContent.includes("42 trips · page 1 of 3"));

    // Typing in the keyword field sends nothing until Apply.
    const kw = host.querySelector("#trf-keyword");
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setValue.call(kw, "depot");
      kw.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    await settle();
    assert.equal(listCalls.length, 1, "no request per keystroke");
    await act(async () => host.querySelector("form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })));
    await settle();
    assert.equal(listCalls.length, 2);
    same([listCalls[1].keyword, listCalls[1].pageNumber], ["depot", 1]);

    // Download twice quickly on one row → one report request, one download; the row shows its own spinner.
    const btn = () => host.querySelector("[data-download-trip='1001']");
    await act(async () => btn().click());
    await act(async () => btn().click());
    assert.equal(btn().getAttribute("aria-busy"), "true");
    assert.equal(host.querySelector("[data-download-trip='1002']").disabled, false, "other rows stay usable");
    release();
    await settle();
    same([reportCalls, downloads], [[1001], [1001]]);
    assert.equal(btn().getAttribute("aria-busy"), "false");

    // View Report shows the same original times as the grid row (03:00Z / 04:30Z) and the Evidence Index alert time.
    await act(async () => host.querySelector("[aria-label='View report for trip 1001']").click());
    await settle();
    const view = window.document.querySelector("[data-report-view]");
    assert.ok(view, "drawer open");
    assert.ok(view.textContent.includes("16 Nov 2026, 3:00 AM – 16 Nov 2026, 4:30 AM"), "drawer period = grid start/end");
    assert.ok(view.textContent.includes("16 Nov 2026, 3:10 AM"), "alert / evidence time as received (03:10:05Z)");
    assert.ok(!/8:30 AM|8:40 AM|10:00 AM/.test(view.textContent), "no +5:30 anywhere in the drawer");
  } finally {
    await act(async () => root.unmount());
  }
});
