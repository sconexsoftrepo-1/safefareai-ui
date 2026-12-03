// Journey creation workspace (Dispatch → New journey). Pure rules plus source-level wiring checks.
// MOCKED ONLY: no browser, no BFF, no Google.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, "src", f), "utf8");
const code = (f) => read(f).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
const same = (got, want, msg) => assert.equal(JSON.stringify(got), JSON.stringify(want), msg);
const realm = createRealm({ Intl, Date, URL, TextDecoder, TextEncoder, process: { env: {} }, location: { protocol: "https:" } });
const OM = () => realm.require("components/drive-vision/operations/operations-model");
const RP = () => realm.require("components/drive-vision/map/route-planner");

test("JW blocker: outdated route first, then fields, then a running calculation, then the conflict check", () => {
  const { journeyBlocker } = OM();
  assert.equal(journeyBlocker({ errors: { title: "x" }, routing: true, stale: true, checkedCurrent: false }), "stale");
  assert.equal(journeyBlocker({ errors: { title: "x" }, routing: true, stale: false, checkedCurrent: true }), "fields");
  assert.equal(journeyBlocker({ errors: {}, routing: true, stale: false, checkedCurrent: true }), "routing");
  assert.equal(journeyBlocker({ errors: {}, routing: false, stale: false, checkedCurrent: false }), "check");
  assert.equal(journeyBlocker({ errors: {}, routing: false, stale: false, checkedCurrent: true }), null);
});

test("JW submission: a draft edited after its conflict check is blocked; an outdated route never reaches the body", () => {
  const om = OM();
  const form = {
    ...om.EMPTY_DISPATCH_FORM,
    deviceId: "1",
    driverId: "2",
    title: "Begumpet to HITEC City",
    scheduledStart: "2026-12-01T09:00",
    scheduledEnd: "2026-12-01T10:30",
    originPoint: { lat: 17.4448, lon: 78.4664, placeId: "o" },
    destinationPoint: { lat: 17.4474, lon: 78.3762, placeId: "d" },
  };
  const withRoute = { ...form, route: { polyline: "abc", distanceM: 11235, durationS: 1501, forPlaces: om.routeSignature(form) } };
  const errors = om.validateDispatchForm(withRoute);
  same(errors, {});
  // The workspace compares the checked draft with the current one (JSON), exactly as the old drawer did.
  const checked = JSON.stringify(withRoute);
  const edited = { ...withRoute, instructions: "Gate 2" };
  assert.equal(om.journeyBlocker({ errors, routing: false, stale: om.routeIsStale(edited), checkedCurrent: JSON.stringify(edited) === checked }), "check");
  const moved = { ...withRoute, waypoints: [{ lat: 17.44, lon: 78.44 }] };
  assert.equal(om.journeyBlocker({ errors: om.validateDispatchForm(moved), routing: false, stale: om.routeIsStale(moved), checkedCurrent: true }), "stale");
  assert.ok(!("routePolyline" in om.dispatchRequestBody(moved)));
  same([om.dispatchRequestBody(withRoute).estimatedDistanceM, om.dispatchRequestBody(withRoute).estimatedDurationS], [11235, 1501]);
});

test("JW schedule summary: IST wall-clock inputs shown as entered (no ±5:30), with the length", () => {
  const { scheduleSummary } = OM();
  const s = scheduleSummary({ scheduledStart: "2026-12-01T09:00", scheduledEnd: "2026-12-01T10:30", reportingTime: "2026-12-01T08:45" });
  assert.match(s.start, /01 Dec, 09:00/);
  assert.match(s.end, /01 Dec, 10:30/);
  assert.equal(s.length, "1 h 30 min");
  assert.match(s.reporting, /08:45/);
  assert.equal(scheduleSummary({ scheduledStart: "", scheduledEnd: "", reportingTime: "" }), null);
  assert.equal(scheduleSummary({ scheduledStart: "2026-12-01T09:00", scheduledEnd: "2026-12-01T08:00", reportingTime: "" }).length, null, "no length for a reversed range");
});

test("JW formats: distance in km, travel time readable", () => {
  const rp = RP();
  same([rp.formatRouteKm(11235), rp.formatRouteKm(400), rp.formatRouteKm(null)], ["11.2 km", "0.4 km", "—"]);
  same([rp.formatTravelTime(20), rp.formatTravelTime(1501), rp.formatTravelTime(3600), rp.formatTravelTime(3900), rp.formatTravelTime(undefined)], ["< 1 min", "25 min", "1 h", "1 h 5 min", "—"]);
});

test("JW searchable select: every word must match the label or the identifier hint", () => {
  const { filterOptions } = realm.require("components/drive-vision/operations/searchable-select-model");
  const opts = [
    { value: "1", label: "Ravi Kumar", hint: "ID 1011 · +91 90000 00000" },
    { value: "2", label: "Anil Reddy", hint: "ID 1013" },
  ];
  same(filterOptions(opts, "").map((o) => o.value), ["1", "2"]);
  same(filterOptions(opts, "ravi").map((o) => o.value), ["1"]);
  same(filterOptions(opts, "1013").map((o) => o.value), ["2"]);
  same(filterOptions(opts, "kumar 90000").map((o) => o.value), ["1"]);
  same(filterOptions(opts, "nobody"), []);
});

test("JW wiring: the workspace replaces the drawer and keeps the check → confirm → create/update flow", () => {
  const ws = code("components/drive-vision/operations/journey-workspace.tsx");
  const page = code("components/drive-vision/operations/dispatch-page.tsx");
  assert.doesNotMatch(page, /DispatchFormPanel|DispatchRouteEditor/, "the old drawer form is gone");
  assert.match(page, /<JourneyWorkspace /);
  assert.match(ws, /operationsService\.checkDispatch\(dispatchRequestBody\(form\)\)/);
  assert.match(ws, /operationsService\.createDispatch\(body\)/);
  assert.match(ws, /operationsService\.updateDispatch\(dispatchId!, body\)/);
  assert.match(ws, /disabled=\{!form \|\| blocker !== null \|\| checking\}/, "Create is gated by the blocker");
  assert.match(ws, /<ConfirmDialog[\s\S]*onConfirm=\{save\}/, "confirmation (busy state) guards duplicate submission");
  assert.equal((ws.match(/<RouteMapPanel /g) ?? []).length, 1, "one map instance for desktop and mobile");
  // Order by importance: name → route → assignment → schedule → advanced arrival → driver instructions & notes.
  const order = ['id="dpf-title"', "Plan your route", 'title="Assignment"', 'title="Schedule"', "<AdvancedArrivalSettings ", "<DriverNotes "].map((t) => ws.indexOf(t));
  assert.ok(order.every((i) => i > 0), "every section is present");
  same(order, [...order].sort((a, b) => a - b));
  assert.match(ws, /title="Driver instructions & notes"/);
  assert.match(ws, /id="dpf-instructions"[\s\S]*id="dpf-routeNotes"/, "both fields kept, separately");
  assert.match(ws, /function DriverNotes[\s\S]*useState\(false\)/, "notes collapsed by default");
  assert.match(ws, /Fleet time \(IST\)/);
  assert.match(ws, /journeyReadiness\(gate\)/, "the footer readiness uses the same gate as the Create button");
  const editor = code("components/drive-vision/operations/dispatch-route-editor.tsx");
  assert.match(editor, /Advanced arrival settings/);
  assert.match(editor, /useState\(false\)[\s\S]*Advanced arrival settings/, "collapsed by default");
  assert.match(editor, /Add an origin and destination to plan your route\./);
  assert.match(editor, /Needs recalculation/);
  assert.doesNotMatch(editor + ws, /DirectionsService|DirectionsRenderer|maps\/api\/js/);
});

test("JW readiness: lists exactly what blocks Create, in form order, and is empty only when journeyBlocker is null", () => {
  const { journeyReadiness, journeyBlocker, validateDispatchForm, EMPTY_DISPATCH_FORM } = OM();
  const keys = (input) => journeyReadiness(input).map((i) => i.key);
  const empty = { errors: validateDispatchForm(EMPTY_DISPATCH_FORM), routing: false, stale: false, checkedCurrent: false };
  same(keys(empty), ["title", "driver", "vehicle", "schedule"], "no route rule is invented: an empty route is allowed by validation");
  same(journeyReadiness(empty).map((i) => i.focus), ["dpf-title", "dpf-driverId", "dpf-deviceId", "dpf-scheduledStart"]);
  same(keys({ errors: { scheduledEnd: "The end must be after the start." }, routing: false, stale: false, checkedCurrent: false }).length, 1);
  assert.equal(journeyReadiness({ errors: { scheduledEnd: "The end must be after the start." }, routing: false, stale: false, checkedCurrent: false })[0].label, "End after start");
  same(keys({ errors: { routePolyline: "x" }, routing: false, stale: true, checkedCurrent: true }), ["route"]);
  same(keys({ errors: {}, routing: true, stale: false, checkedCurrent: true }), ["route"]);
  same(journeyReadiness({ errors: { originRadiusM: "x", instructions: "y" }, routing: false, stale: false, checkedCurrent: false }).map((i) => i.label), ["Fix 2 fields"]);
  same(keys({ errors: {}, routing: false, stale: false, checkedCurrent: false }), ["check"]);
  same(keys({ errors: {}, routing: false, stale: false, checkedCurrent: true }), []);
  for (const errors of [{}, { title: "x" }, { routePolyline: "x" }, { originRadiusM: "x" }])
    for (const routing of [false, true])
      for (const stale of [false, true])
        for (const checkedCurrent of [false, true]) {
          const input = { errors, routing, stale, checkedCurrent };
          assert.equal(journeyReadiness(input).length === 0, journeyBlocker(input) === null, JSON.stringify(input));
        }
});
