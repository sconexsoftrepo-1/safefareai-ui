// Journey & Dispatch integration (docs/openapi/openapi-journey-dispatch.json).
// MOCKED ONLY: requests go to a stub fetch; responses are the backend's sample bundle in docs/openapi/samples
// (or minimal hand-built objects where noted). Nothing here talks to the BFF or to Google.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");
const { MemoryStorage, createLockManager } = require("./helpers/browser-fakes.cjs");

const ROOT = path.join(__dirname, "..");
const SPEC = require(path.join(ROOT, "docs", "openapi", "openapi-journey-dispatch.json"));
const SAMPLES = path.join(ROOT, "docs", "openapi", "samples");
const sample = (name) => JSON.parse(fs.readFileSync(path.join(SAMPLES, name), "utf8"));
const same = (got, want, msg) => assert.equal(JSON.stringify(got), JSON.stringify(want), msg);
const STORAGE_KEY = "safefare:session:v1";

/** Does `METHOD /api/v1/x/12/y` match a templated path of the journey-dispatch contract? */
function inSpec(method, pathname) {
  return Object.entries(SPEC.paths).some(([p, ops]) => ops[method.toLowerCase()] && new RegExp(`^${p.replace(/\{[^}]+\}/g, "[^/]+")}$`).test(pathname));
}

function openRealm(respond = () => [200, { code: 200, msg: "Success", data: null }]) {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ accessToken: "a.b.c", tokenType: "Bearer", accessExpiresAt: Date.now() + 10 * 60_000, refreshToken: "r", refreshExpiresAt: null }));
  const calls = [];
  async function fetch(url, init = {}) {
    const u = new URL(url);
    const call = { method: init.method ?? "GET", path: u.pathname, query: Object.fromEntries([...new Set(u.searchParams.keys())].map((k) => [k, u.searchParams.getAll(k).length > 1 ? u.searchParams.getAll(k) : u.searchParams.get(k)])), body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const [status, body] = respond(call);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }
  const sink = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, () => {}]));
  const realm = createRealm(
    { console: sink, sessionStorage: storage, navigator: { locks: createLockManager() }, fetch, AbortSignal, performance, crypto: globalThis.crypto, atob, structuredClone, URL, Response, Intl, Date, process: { env: { NODE_ENV: "test", NEXT_PUBLIC_API_BASE_URL: "http://api.test" } } },
    { react: { useSyncExternalStore: () => undefined } }
  );
  const r = (m) => realm.require(`features/drive-vision/api/${m}`);
  return { calls, ops: r("operations-service").operationsService, driver: r("driver-app-service").driverAppService, alerts: r("alert-service").alertService, reports: r("trip-report-service"), insight: r("insight-service").insightService, errors: r("errors") };
}

const pure = createRealm({ Intl, Date, URL, TextDecoder, TextEncoder, process: { env: {} }, location: { protocol: "https:" } });
const J = () => pure.require("components/drive-vision/operations/journey-model");
const RP = () => pure.require("components/drive-vision/map/route-planner");
const OM = () => pure.require("components/drive-vision/operations/operations-model");
const T = () => pure.require("features/drive-vision/utils/time");

// ── Requests ─────────────────────────────────────────────────────────────────

const CASES = [
  ["dispatch list with shift/driver/vehicle/status filters", (s) => s.ops.listDispatches({ from: "2026-11-30T00:00:00+05:30", to: "2026-12-01T00:00:00+05:30", status: ["IN_PROGRESS"], driverId: 4, deviceId: 7, shiftId: 68, pageNumber: 2, pageSize: 20 }), { method: "GET", path: "/api/v1/dispatches", query: { from: "2026-11-30T00:00:00+05:30", to: "2026-12-01T00:00:00+05:30", status: "IN_PROGRESS", driverId: "4", deviceId: "7", shiftId: "68", pageNumber: "2", pageSize: "20" } }],
  ["fleet journey", (s) => s.ops.journey(396), { method: "GET", path: "/api/v1/dispatches/396/journey" }],
  ["reconcile journey", (s) => s.ops.reconcileJourney(396), { method: "POST", path: "/api/v1/dispatches/396/journey/reconcile" }],
  ["fleet stop classification", (s) => s.ops.classifyStop(396, 5, { status: "CONFIRMED", category: "FOOD", note: "Lunch break" }), { method: "PUT", path: "/api/v1/dispatches/396/stops/5", body: { status: "CONFIRMED", category: "FOOD", note: "Lunch break" } }],
  ["segment review queue", (s) => s.ops.segmentReviewQueue({ pageNumber: 1, pageSize: 20 }), { method: "GET", path: "/api/v1/dispatches/trip-segments/review", query: { pageNumber: "1", pageSize: "20" } }],
  ["resolve segment", (s) => s.ops.resolveSegment(396, 13, { decision: "ACCEPT", note: "ok" }), { method: "POST", path: "/api/v1/dispatches/396/trip-segments/13/resolve", body: { decision: "ACCEPT", note: "ok" } }],
  ["driver dispatches by shift", (s) => s.driver.dispatches({ shiftId: 68, pageNumber: 1, pageSize: 20 }), { method: "GET", path: "/api/v1/driver/dispatches", query: { shiftId: "68", pageNumber: "1", pageSize: "20" } }],
  ["driver dispatch detail", (s) => s.driver.dispatch(396), { method: "GET", path: "/api/v1/driver/dispatches/396" }],
  ["driver accept", (s) => s.driver.dispatchAction(396, "accept"), { method: "POST", path: "/api/v1/driver/dispatches/396/accept" }],
  ["driver decline", (s) => s.driver.decline(396, { reason: "Sick" }), { method: "POST", path: "/api/v1/driver/dispatches/396/decline", body: { reason: "Sick" } }],
  ["driver start", (s) => s.driver.dispatchAction(396, "start"), { method: "POST", path: "/api/v1/driver/dispatches/396/start" }],
  ["driver complete", (s) => s.driver.dispatchAction(396, "complete"), { method: "POST", path: "/api/v1/driver/dispatches/396/complete" }],
  ["driver arrival not yet", (s) => s.driver.arrivalNotYet(396), { method: "POST", path: "/api/v1/driver/dispatches/396/arrival/not-yet" }],
  ["driver journey", (s) => s.driver.journey(396), { method: "GET", path: "/api/v1/driver/dispatches/396/journey" }],
  ["driver stop classification", (s) => s.driver.classifyStop(396, 5, { status: "REJECTED" }), { method: "PUT", path: "/api/v1/driver/dispatches/396/stops/5", body: { status: "REJECTED" } }],
  ["driver assignment", (s) => s.driver.assignment(), { method: "GET", path: "/api/v1/driver/assignment" }],
  ["shift start", (s) => s.driver.startShift({ deviceId: 5558, odometerKm: 48210.5 }), { method: "POST", path: "/api/v1/driver/shifts/start", body: { deviceId: 5558, odometerKm: 48210.5 } }],
  ["shift current", (s) => s.driver.currentShift(), { method: "GET", path: "/api/v1/driver/shifts/current" }],
  ["shift end", (s) => s.driver.endShift({ odometerKm: 48230 }), { method: "POST", path: "/api/v1/driver/shifts/end", body: { odometerKm: 48230 } }],
  ["dispatch notifications", (s) => s.alerts.unreadDispatchNotifications(), { method: "GET", path: "/api/v1/notifications", query: { type: "DISPATCH", unreadOnly: "true", pageNumber: "1", pageSize: "20" } }],
  ["master trip list", (s) => s.reports.masterTripReportService.list({ from: "2026-11-24T00:00:00+05:30", to: "2026-12-01T00:00:00+05:30", driverId: 3, deviceId: 4, status: "COMPLETED", startMethod: "MANUAL", completionMethod: "GPS_AUTO", pageNumber: 1, pageSize: 20 }), { method: "GET", path: "/api/v1/reports/master-trips", query: { from: "2026-11-24T00:00:00+05:30", to: "2026-12-01T00:00:00+05:30", driverId: "3", deviceId: "4", status: "COMPLETED", startMethod: "MANUAL", completionMethod: "GPS_AUTO", pageNumber: "1", pageSize: "20" } }],
  ["master trip detail", (s) => s.reports.masterTripReportService.report(277), { method: "GET", path: "/api/v1/reports/master-trips/277", query: { includeRoute: "true", maxRoutePoints: "1000", includeEvidence: "true" } }],
];

for (const [label, run, want] of CASES) {
  test(`JD request: ${label} → ${want.method} ${want.path} (in openapi-journey-dispatch.json)`, async () => {
    const s = openRealm();
    await run(s);
    assert.equal(s.calls.length, 1);
    const c = s.calls[0];
    assert.equal(c.method, want.method);
    assert.equal(c.path, want.path);
    assert.ok(inSpec(c.method, c.path), `${c.method} ${c.path} is in the latest contract`);
    if (want.query) same(c.query, want.query);
    if (want.body) same(c.body, want.body);
  });
}

test("JD dispatch request: every new DispatchRequest field is a documented property", () => {
  const props = Object.keys(SPEC.components.schemas.DispatchRequest.properties);
  for (const f of ["deviceId", "driverId", "title", "origin", "destination", "originLat", "originLon", "destinationLat", "destinationLon", "originPlaceId", "destinationPlaceId", "waypoints", "routePolyline", "estimatedDistanceM", "estimatedDurationS", "originRadiusM", "destinationRadiusM", "destinationDwellSeconds", "scheduledStart", "scheduledEnd", "reportingTime", "routeNotes", "instructions"]) assert.ok(props.includes(f), f);
  assert.equal(SPEC.components.schemas.DispatchRequest.properties.waypoints.maxItems, 25);
});

test("JD errors: 409 / 400 envelopes from the samples reject with the server's message and code", async () => {
  for (const [file, status, code] of [
    ["04-ERROR-409-start-without-shift.json", 409, "OPERATION_NOT_ALLOWED"],
    ["10-ERROR-409-not-yet-twice.json", 409, "OPERATION_NOT_ALLOWED"],
    ["11-ERROR-409-end-shift-trip-in-progress.json", 409, "OPERATION_NOT_ALLOWED"],
    ["13-ERROR-400-confirm-stop-without-category.json", 400, "INVALID_VALUE"],
  ]) {
    const body = sample(file);
    const s = openRealm(() => [status, body]);
    const err = await s.driver.dispatchAction(396, "start").catch((e) => e);
    assert.ok(s.errors.isApiError(err), file);
    assert.equal(err.status, status);
    assert.equal(err.errorCode, code);
    assert.equal(s.errors.describeApiError(err), body.msg, "the server's own message is shown");
  }
});

test("JD shift: current shift carries dispatches, activeDispatchId and activeVendorTrip as returned", async () => {
  const s = openRealm(() => [200, sample("29-POST-driver-shifts-start-late-active-vendor-trip.json")]);
  const shift = await s.driver.currentShift();
  same(shift.activeVendorTrip, { tripId: 913, startTime: "2026-11-30T18:14:58+05:30", startedBeforeShift: true });
  same(shift.dispatches, []);
  assert.equal(shift.activeDispatchId, null);
});

test("JD master list: rows and total from the envelope; detail data as returned", async () => {
  const list = sample("18-GET-reports-master-trips-list.json");
  const s = openRealm(() => [200, list]);
  const res = await s.reports.masterTripReportService.list({ pageNumber: 1, pageSize: 20 });
  assert.equal(res.total, 1);
  assert.equal(res.rows[0].masterTripId, 396);
  await assert.rejects(() => s.reports.masterTripReportService.list({ pageSize: 101 }), /pageSize/);
  await assert.rejects(() => s.reports.masterTripReportService.report(0), /masterTripId/);
});

// ── Workflow rules ───────────────────────────────────────────────────────────

test("JD workflow: Start needs an open shift and no other trip in progress; Complete only while IN_PROGRESS", () => {
  const j = J();
  const accepted = { id: 1, status: "ACCEPTED" };
  assert.equal(j.driverStepState(accepted, { shiftOpen: false, inProgressId: null }).start, j.START_NEEDS_SHIFT);
  assert.equal(j.driverStepState(accepted, { shiftOpen: true, inProgressId: 9 }).start, j.ONE_IN_PROGRESS);
  assert.equal(j.driverStepState(accepted, { shiftOpen: true, inProgressId: null }).start, null);
  assert.ok(j.driverStepState(accepted, { shiftOpen: true, inProgressId: null }).complete, "not before start");
  assert.equal(j.driverStepState({ id: 2, status: "ASSIGNED" }, { shiftOpen: true, inProgressId: null }).accept, null);
  assert.ok(j.driverStepState({ id: 2, status: "ASSIGNED" }, { shiftOpen: true, inProgressId: null }).start, "accept first");
  const running = j.driverStepState({ id: 3, status: "IN_PROGRESS", arrivalStatus: null }, { shiftOpen: true, inProgressId: 3 });
  assert.equal(running.complete, null, "manual completion works without GPS / arrival");
  assert.ok(running["not-yet"], "Not yet only for a detected arrival");
  assert.equal(j.driverStepState({ id: 3, status: "IN_PROGRESS", arrivalStatus: "DETECTED" }, { shiftOpen: true, inProgressId: 3 })["not-yet"], null);
  for (const st of ["COMPLETED", "CANCELLED", "DECLINED"]) assert.ok(Object.values(j.driverStepState({ id: 4, status: st }, { shiftOpen: true, inProgressId: null })).every((v) => v), st);
});

test("JD arrival prompt: only IN_PROGRESS + DETECTED; a new detection gets a new key; NOT_YET never prompts", () => {
  const j = J();
  const detected = sample("07-GET-driver-dispatch-arrival-detected.json").data;
  assert.equal(j.showsArrivalPrompt(detected), true);
  assert.equal(j.showsArrivalPrompt({ ...detected, arrivalStatus: "NOT_YET" }), false);
  assert.equal(j.showsArrivalPrompt({ ...detected, status: "COMPLETED" }), false);
  assert.equal(j.showsArrivalPrompt({ ...detected, arrivalStatus: null }), false);
  const notYet = sample("09-POST-driver-arrival-not-yet.json").data;
  assert.equal(notYet.status, "IN_PROGRESS");
  assert.equal(j.showsArrivalPrompt(notYet), false, "after Not yet the trip stays in progress without a prompt");
  assert.notEqual(j.arrivalPromptKey(detected), j.arrivalPromptKey({ ...detected, arrivalDetectedAt: "2026-11-30T18:40:00+05:30" }));
});

test("JD shift end: blocked while a dispatch is IN_PROGRESS (shift dispatches, activeDispatchId or the assignment)", () => {
  const j = J();
  const shift = sample("12-GET-dispatch-journey-in-progress.json").data.shift;
  assert.match(j.endShiftBlock(shift, null), /#396/);
  const done = sample("16-GET-driver-shifts-current.json").data;
  assert.equal(j.endShiftBlock(done, null), null, "completed trips don't block");
  assert.match(j.endShiftBlock(done, 7), /#7/);
  assert.equal(j.inProgressDispatchId({ activeTrip: { id: 5, status: "IN_PROGRESS" } }, null), 5);
  assert.equal(j.inProgressDispatchId({}, { activeDispatchId: 6 }), 6);
  assert.equal(j.shiftIsOpen(done), true);
  assert.equal(j.shiftIsOpen({ ...done, open: false, endedAt: "2026-11-30T20:00:00+05:30" }), false);
});

test("JD notifications: only unread DISPATCH notifications for the active dispatch; signature changes with the set", () => {
  const j = J();
  const items = sample("08-GET-notifications-type-DISPATCH.json").data;
  const mine = j.dispatchNotificationsFor(items, 396);
  assert.ok(mine.length >= 1);
  assert.ok(mine.every((n) => n.refId === "396"));
  same(j.dispatchNotificationsFor(items, null), []);
  assert.notEqual(j.notificationSignature(mine), j.notificationSignature(mine.slice(1)));
  const wf = fs.readFileSync(path.join(ROOT, "src/components/drive-vision/operations/driver-trip-workflow.tsx"), "utf8");
  const ms = Number(/DISPATCH_NOTIFICATION_POLL_MS = ([\d_]+)/.exec(wf)[1].replace(/_/g, ""));
  assert.ok(ms >= 10_000 && ms <= 30_000, "Dispatch notifications are polled every 10–30 s");
  assert.doesNotMatch(wf, /notifications\/poll/, "the AI_EVENT/ALARM poll is not used for dispatches");
});

// ── Segments, distance, stops ────────────────────────────────────────────────

test("JD distance: a null counted distance is never replaced; REVIEW not counted; incomplete distance flagged", () => {
  const j = J();
  const partial = sample("30-GET-dispatch-journey-partial-active-at-start.json").data;
  const seg = partial.tripSegments[0];
  assert.equal(seg.countedDistanceKm, null);
  assert.equal(seg.tripDistanceKm, 4.2);
  assert.equal(j.segmentDistanceText(seg), "Not available");
  assert.doesNotMatch(j.segmentDistanceText(seg), /4\.2/);
  assert.match(j.segmentDistanceText({ status: "REVIEW", countedDistanceKm: 1.5 }), /not counted until resolved/);
  same(j.journeyDistanceText(partial.summary), { value: "0 km", incomplete: true });
  same(j.journeyDistanceText(sample("12-GET-dispatch-journey-in-progress.json").data.summary), { value: "2.85 km", incomplete: false });
});

test("JD stops: category required to confirm, cleared on reject, OBSOLETE read-only", () => {
  const j = J();
  assert.ok(j.stopDecisionProblem({ status: "CONFIRMED", category: "", note: "" }));
  assert.equal(j.stopDecisionProblem({ status: "CONFIRMED", category: "FOOD", note: "Lunch break" }), null);
  same(j.stopDecisionBody({ status: "CONFIRMED", category: "FOOD", note: " Lunch break " }), { status: "CONFIRMED", category: "FOOD", note: "Lunch break" });
  same(j.stopDecisionBody({ status: "REJECTED", category: "FOOD", note: "" }), { status: "REJECTED" });
  assert.ok(j.stopReadOnlyReason({ id: 1, status: "OBSOLETE" }));
  assert.equal(j.stopReadOnlyReason({ id: 1, status: "DETECTED" }), null);
});

test("JD map: planned polyline decoded, actual GPS points ordered, origin/destination/waypoints/stops placed from data only", () => {
  const j = J();
  const journey = sample("12-GET-dispatch-journey-in-progress.json").data;
  const g = j.journeyGeometry(journey);
  assert.ok(g.planned.length >= 2);
  // The sample's routePolyline is synthetic: it decodes near Hyderabad (17.527, 78.580), not at the sample's origin.
  same(g.planned[0], { lat: 17.52685, lon: 78.57977 });
  assert.equal(g.planned.length, 4);
  assert.equal(g.actual.length + g.skippedPoints, journey.route.points.length);
  same(g.origin, { lat: 17.4401, lon: 78.3489 });
  assert.equal(g.waypoints.length, 1);
  assert.equal(g.stops.length, 1);
  same(j.journeyGeometry({}).planned, []);
  const tl = j.journeyTimeline(journey);
  assert.ok(tl.length > 3);
  assert.ok(tl.every((e, i) => i === 0 || tl[i - 1].ms <= e.ms), "time order");
});

// ── Route planner & dispatch form ────────────────────────────────────────────

test("JD polyline: decodes Google's reference example; route request needs origin, destination and ≤ 25 valid waypoints", () => {
  const rp = RP();
  same(rp.decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@"), [{ lat: 38.5, lon: -120.2 }, { lat: 40.7, lon: -120.95 }, { lat: 43.252, lon: -126.453 }]);
  same(rp.decodePolyline(""), []);
  assert.ok(rp.routeRequestProblem({ lat: 17, lon: 78 }, null, []));
  assert.ok(rp.routeRequestProblem({ lat: 17, lon: 78 }, { lat: 17.1, lon: 78.1 }, Array.from({ length: 26 }, () => ({ lat: 17, lon: 78 }))));
  assert.equal(rp.routeRequestProblem({ lat: 17, lon: 78 }, { lat: 17.1, lon: 78.1 }, Array.from({ length: 25 }, () => ({ lat: 17, lon: 78 }))), null);
});

test("JD dispatch form: route fields round-trip; radius/dwell/waypoint limits validated", () => {
  const om = OM();
  const d = sample("12-GET-dispatch-journey-in-progress.json").data.dispatch;
  const form = om.dispatchFormFrom(d);
  assert.equal(om.validateDispatchForm(form).waypoints, undefined);
  const body = om.dispatchRequestBody(form);
  for (const f of ["originLat", "originLon", "destinationLat", "destinationLon", "originPlaceId", "destinationPlaceId", "routePolyline", "estimatedDistanceM", "estimatedDurationS", "destinationRadiusM", "destinationDwellSeconds"]) same(body[f], d[f], f);
  assert.equal(body.originRadiusM, undefined, "null radius → server default, not sent");
  same(body.waypoints, d.waypoints);
  same(om.dispatchRequestBody({ ...form, waypoints: [] }).waypoints, [], "an edit that removes all waypoints clears them");
  const bad = om.validateDispatchForm({ ...form, originRadiusM: "10", destinationRadiusM: "6000", destinationDwellSeconds: "5", waypoints: Array.from({ length: 26 }, () => ({ lat: 17, lon: 78 })) });
  assert.ok(bad.originRadiusM && bad.destinationRadiusM && bad.destinationDwellSeconds && bad.waypoints);
});

// ── Time ─────────────────────────────────────────────────────────────────────

test("JD time: IST calendar days become explicit +05:30 boundaries, [from, to); responses parsed with their own offset", () => {
  const t = T();
  same(t.fleetDayRange("2026-11-30", "2026-11-30"), { from: "2026-11-30T00:00:00+05:30", to: "2026-12-01T00:00:00+05:30" });
  same(t.fleetDayRange("2026-12-31", ""), { from: "2026-12-31T00:00:00+05:30" });
  same(t.fleetDayRange("2026-11-30", "2026-11-29"), null);
  same(t.fleetDayRange("2026-02-30", ""), null);
  assert.equal(t.fleetToday(new Date("2026-11-30T19:00:00Z")), "2026-12-01", "IST day, not UTC");
  assert.equal(t.isoInstant("2026-11-30T16:49:41+05:30"), Date.parse("2026-11-30T11:19:41Z"));
  assert.equal(t.isoInstant("nope"), null);
});

// ── Master trip report document ──────────────────────────────────────────────

test("JD master report: master-trip sections first, shared sections reused, header labelled, nothing invented", () => {
  const M = pure.require("components/drive-vision/reports/master-trip-report");
  const data = sample("40-GET-reports-master-trip-detail-REAL.json").data;
  const doc = M.buildMasterTripReportDocument(data);
  assert.equal(doc.header.title, M.MASTER_REPORT_TITLE);
  assert.equal(doc.header.tripId, "277");
  same(doc.header.labels, { id: "Master Trip ID", period: "Report window", subject: "Master trip" });
  const ids = doc.sections.map((s) => s.id);
  same(ids.slice(0, 2), ["master-trip", "times"]);
  for (const id of ["driving-idle", "vehicle-driver", "gps-trips", "events", "compliance"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("dispatch"), "the master trip replaces the dispatch section");
  same(doc.sections.map((s) => s.letter), doc.sections.map((_, i) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i]));
  const gps = doc.sections.find((s) => s.id === "gps-trips");
  assert.ok(gps.blocks.some((b) => b.kind === "note" && /No GPS trips/.test(b.text)), "empty GPS trips say so");
  const text = JSON.stringify(doc);
  assert.doesNotMatch(text, /9994998585/, "SIM number never shown");
  assert.match(M.masterTripReportFileName(data, 277), /^master-trip-277-AP31Z0044-2026-11-11\.pdf$/);
  const empty = M.buildMasterTripReportDocument({});
  assert.ok(empty.sections.find((s) => s.id === "master-trip").blocks.some((b) => b.kind === "note"));
});

// ── Existing trip APIs (schema-name collision) ───────────────────────────────

test("JD trip adapters: trip-shaped route/summary pass through; the documented journey-named shape maps same-meaning fields only", () => {
  const A = pure.require("features/drive-vision/api/trip-adapters");
  const route = A.normalizeTripRoute({ trip: { id: 1 }, points: [{ deviceTime: "2026-11-11T10:00:00Z", lat: 17, lon: 78 }, { time: "2026-11-11T10:01:00Z", lat: 17.1, lon: 78.1 }], truncated: false, stops: [], events: [] });
  same(route.points.map((p) => p.deviceTime), ["2026-11-11T10:00:00Z", "2026-11-11T10:01:00Z"]);
  same(route.trip, { id: 1 });
  const legacy = { from: "a", tripCount: 3, totalDistanceKm: 12 };
  same(A.normalizeTripSummary(legacy), legacy);
  same(A.normalizeTripSummary({ coverageStart: "s", coverageEnd: "e", distanceKm: 2.5, drivingSeconds: 60, alertCount: 4 }), { from: "s", to: "e", totalDistanceKm: 2.5, totalDrivingSeconds: 60 });
  same(A.normalizeTripSummary(null), {});
});

test("JD maps: the dispatch planner uses the existing loader and config — no second loader or key", () => {
  const planner = fs.readFileSync(path.join(ROOT, "src/components/drive-vision/map/route-planner.ts"), "utf8");
  assert.match(planner, /from "\.\/google-maps-loader"/);
  assert.match(planner, /from "\.\/google-maps-config"/);
  assert.doesNotMatch(planner, /maps\.googleapis\.com|createElement\("script"\)/);
  const srcFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? srcFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const loaders = srcFiles(path.join(ROOT, "src")).filter((f) => /\.(ts|tsx)$/.test(f) && /maps\/api\/js/.test(fs.readFileSync(f, "utf8")));
  same(loaders.map((f) => path.basename(f)), ["google-maps-loader.ts"]);
});
