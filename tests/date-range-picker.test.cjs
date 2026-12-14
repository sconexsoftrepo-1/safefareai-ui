// Shared date-only range filter: utils/time.ts day-range helpers (pure) and the DateRangePicker component (jsdom).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const { createRealm } = require("./helpers/load-ts.cjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, "src", rel), "utf8");
const same = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg);

const pure = createRealm({ Intl, Date, URL, URLSearchParams, process: { env: {} } });
const t = pure.require("features/drive-vision/utils/time");
// selectors.ts reaches the store (React, zustand): resolve bare packages from node_modules.
const packages = new Proxy({}, {
  getOwnPropertyDescriptor(target, spec) {
    if (typeof spec === "string" && !spec.startsWith(".") && !spec.startsWith("@/")) {
      if (!Object.hasOwn(target, spec)) target[spec] = require(spec);
      return Object.getOwnPropertyDescriptor(target, spec);
    }
    return undefined;
  },
});
const selectors = () => createRealm({ Intl, Date, URL, URLSearchParams, process: { env: {} }, localStorage: undefined }, packages).require("features/drive-vision/selectors");

// 2026-12-08 11:30 IST. Late evening UTC on 7 Dec is already 8 Dec in IST.
const NOW = new Date("2026-12-08T06:00:00Z");
const LATE_UTC = new Date("2026-12-07T20:00:00Z"); // 01:30 IST on 8 Dec

// ── Presets (IST calendar days) ─────────────────────────────────────────────

test("DR presets: Today, Last 7 days and Last 30 days are whole IST calendar days ending today", () => {
  same(t.presetDayRange("today", NOW), { fromDate: "2026-12-08", toDate: "2026-12-08" });
  same(t.presetDayRange("7d", NOW), { fromDate: "2026-12-02", toDate: "2026-12-08" }, "seven days, today included");
  same(t.presetDayRange("30d", NOW), { fromDate: "2026-11-09", toDate: "2026-12-08" }, "thirty days, today included");
  same(t.presetDayRange("next14", NOW), { fromDate: "2026-12-08", toDate: "2026-12-21" });
  same(t.presetDayRange("today", LATE_UTC), { fromDate: "2026-12-08", toDate: "2026-12-08" }, "today is the IST day, not the UTC day");
  assert.equal(t.dayRangeLength({ preset: "7d" }, NOW), 7);
  assert.equal(t.dayRangeLength({ preset: "30d" }, NOW), 30);
});

// ── API parameters ──────────────────────────────────────────────────────────

test("DR query: [from, to) with the +05:30 offset; the To day is included by sending the next day's start", () => {
  same(t.dayRangeQuery({ preset: "custom", fromDate: "2026-12-07", toDate: "2026-12-08" }, NOW), { from: "2026-12-07T00:00:00+05:30", to: "2026-12-09T00:00:00+05:30" });
  same(t.dayRangeQuery({ preset: "today" }, NOW), { from: "2026-12-08T00:00:00+05:30", to: "2026-12-09T00:00:00+05:30" });
  same(t.dayRangeQuery({ preset: "custom", fromDate: "2026-12-31", toDate: "2026-12-31" }, NOW), { from: "2026-12-31T00:00:00+05:30", to: "2027-01-01T00:00:00+05:30" }, "year boundary");
  same(t.dayRangeQuery({ preset: "custom", fromDate: "2028-02-28", toDate: "2028-02-29" }, NOW).to, "2028-03-01T00:00:00+05:30", "leap day");
  same(t.dayRangeQuery({ preset: "custom", fromDate: "2026-12-09", toDate: "2026-12-01" }, NOW), t.dayRangeQuery({ preset: "7d" }, NOW), "an unusable value never sends an open or reversed range");
});

test("DR vendor reads: a range still running ends at now; a past range keeps its exclusive end", () => {
  same(t.dayRangeQuery({ preset: "7d" }, NOW, { capAtNow: true }), { from: "2026-12-02T00:00:00+05:30", to: NOW.toISOString() });
  same(t.dayRangeQuery({ preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-03" }, NOW, { capAtNow: true }), { from: "2026-12-01T00:00:00+05:30", to: "2026-12-04T00:00:00+05:30" });
  assert.equal(t.dayRangeIsOpen({ preset: "7d" }, NOW), true);
  assert.equal(t.dayRangeIsOpen({ preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-07" }, NOW), false);
});

test("DR plain dates: endpoints with `date` parameters (GET /leave-requests) get YYYY-MM-DD, `to` exclusive", () => {
  same(t.dayRangePlainDates({ preset: "custom", fromDate: "2026-12-07", toDate: "2026-12-08" }, NOW), { from: "2026-12-07", to: "2026-12-09" });
  same(t.dayRangePlainDates({ preset: "7d" }, NOW), { from: "2026-12-02", to: "2026-12-09" });
  const leave = read("components/drive-vision/operations/workforce-page.tsx");
  assert.match(leave, /const dates = dayRangePlainDates\(rangeValue, now\);/);
  assert.match(leave, /operationsService\.listLeave\(\{ \.\.\.dates, pageNumber: page, pageSize: PAGE_SIZE \}\)/);
});

// ── Validation ──────────────────────────────────────────────────────────────

test("DR validation: both days required, real dates, From not after To", () => {
  assert.equal(t.dayRangeError("2026-12-01", "2026-12-08"), null);
  assert.equal(t.dayRangeError("2026-12-08", "2026-12-08"), null, "one day is a range");
  assert.match(t.dayRangeError("", "2026-12-08"), /From/);
  assert.match(t.dayRangeError("2026-12-01", ""), /To/);
  assert.match(t.dayRangeError("2026-02-30", "2026-03-01"), /valid From/);
  assert.match(t.dayRangeError("2026-12-09", "2026-12-08"), /on or before/);
});

// ── Labels, URL state, bucketing ────────────────────────────────────────────

test("DR labels and URL params round-trip; defaults are left out", () => {
  assert.equal(t.dayRangeLabel({ preset: "30d" }, NOW), "Last 30 days");
  assert.equal(t.dayRangeText({ preset: "7d" }, NOW), "last 7 days");
  assert.equal(t.dayRangeLabel({ preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-08" }, NOW), "01 Dec 2026 – 08 Dec 2026");
  assert.equal(t.dayRangeLabel({ preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-01" }, NOW), "01 Dec 2026");
  const fallback = { preset: "7d" };
  for (const value of [{ preset: "today" }, { preset: "30d" }, { preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-05" }, fallback]) {
    const q = new URLSearchParams();
    t.setDayRangeParams(q, value, fallback);
    same(t.parseDayRangeParams(q, fallback), value, JSON.stringify(value));
  }
  const q = new URLSearchParams();
  t.setDayRangeParams(q, fallback, fallback);
  assert.equal(q.toString(), "", "the default writes nothing");
  same(t.parseDayRangeParams(new URLSearchParams("range=custom&from=2026-12-09&to=2026-12-01"), fallback), fallback, "reversed custom days are ignored");
  same(t.parseDayRangeParams(new URLSearchParams("range=1y"), fallback), fallback);
});

test("DR dashboard window: a past day is bucketed hourly over 24 h; a multi-day range daily", () => {
  const day = t.dayRangeWindow({ preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-01" }, NOW);
  assert.equal(selectors().bucketTrend([], day).length, 24, "single custom day → 24 hourly buckets");
  const week = t.dayRangeWindow({ preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-07" }, NOW);
  assert.equal(selectors().bucketTrend([], week).length, 7, "seven daily buckets");
  const running = t.dayRangeWindow({ preset: "7d" }, NOW);
  assert.equal(running.to.getTime(), NOW.getTime(), "a running range ends now");
  assert.equal(selectors().bucketTrend([], running).length, 7);
});

// ── Wiring ──────────────────────────────────────────────────────────────────

test("DR wiring: every listed screen uses the shared picker; Trips & Tracking keeps its date-time range", () => {
  const screens = [
    "alerts/alerts-page.tsx",
    "dashboard/fleet-overview.tsx",
    "dashboard/platform-dashboard.tsx",
    "safety/safety-analytics.tsx",
    "trips/trip-history.tsx",
    "reports/reports-page.tsx",
    "geofences/geofence-events.tsx",
    "operations/workforce-page.tsx",
    "operations/dispatch-page.tsx",
    "drivers/drivers-page.tsx",
    "operations/my-work-page.tsx",
    "reports/master-trip-reports-panel.tsx",
    "reports/trip-reports-panel.tsx",
  ];
  for (const s of screens) assert.match(read(`components/drive-vision/${s}`), /<DateRangePicker /, s);
  const playback = read("components/drive-vision/trips/trips-page.tsx");
  assert.match(playback, /type="datetime-local"/, "playback keeps date-time inputs");
  assert.doesNotMatch(playback, /DateRangePicker/);
  for (const s of ["video/video-workspace.tsx", "vehicles/vehicle-operations.tsx", "vehicles/vehicle-detail.tsx"]) assert.doesNotMatch(read(`components/drive-vision/${s}`), /DateRangePicker/, `${s} unchanged`);
  assert.doesNotMatch(read("features/drive-vision/utils/time.ts"), /export function resolveDateRange|DATE_RANGE_OPTIONS/, "one set of range helpers");
});

// ── Component (jsdom) ───────────────────────────────────────────────────────

test("DR component: presets fill both dates, editing switches to Custom, an invalid pair never reaches onChange", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
  const { window } = dom;
  for (const key of ["window", "document", "HTMLElement", "Element", "Node", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Event", "DocumentFragment", "navigator"]) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? window : window[key], configurable: true, writable: true });
  }
  for (const key of Object.getOwnPropertyNames(window)) {
    if (/^(HTML|SVG|Mouse|Keyboard|Pointer|Focus|Custom|UI|Input)\w*$/.test(key) && !(key in globalThis)) Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  }
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require("react");
  const { act } = React;
  const { createRoot } = require("react-dom/client");
  const stubs = { react: React, "react/jsx-runtime": require("react/jsx-runtime") };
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
  const ui = createRealm({ window, document: window.document, HTMLElement: window.HTMLElement, navigator: window.navigator, Intl, Date, URL, URLSearchParams, process: { env: { NODE_ENV: "test" } }, location: window.location, console: { ...console, error() {}, warn() {} } }, modules);
  const { DateRangePicker } = ui.require("components/drive-vision/shared/date-range-picker");

  const changes = [];
  function Harness() {
    const [value, setValue] = React.useState({ preset: "7d" });
    return React.createElement(DateRangePicker, { value, now: NOW, onChange: (v) => (changes.push(v), setValue(v)) });
  }
  const host = window.document.body.appendChild(window.document.createElement("div"));
  const root = createRoot(host);
  const from = () => host.querySelector('input[aria-label="From date (IST)"]');
  const to = () => host.querySelector('input[aria-label="To date (IST), inclusive"]');
  const checked = () => host.querySelector('[role="radio"][aria-checked="true"]').textContent;
  const radio = (label) => [...host.querySelectorAll('[role="radio"]')].find((b) => b.textContent === label);
  const type = async (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setter.call(el, v);
      el.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(React.createElement(Harness)));
    same([from().value, to().value, checked()], ["2026-12-02", "2026-12-08", "Last 7 days"], "default shows the preset's days");
    same([...host.querySelectorAll('[role="radio"]')].map((b) => b.textContent), ["Today", "Last 7 days", "Last 30 days", "Custom"]);

    await act(async () => radio("Last 30 days").dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
    same(changes.at(-1), { preset: "30d" });
    same([from().value, to().value], ["2026-11-09", "2026-12-08"], "a preset fills both dates");

    await type(from(), "2026-12-01");
    same(changes.at(-1), { preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-08" }, "editing a date switches to Custom");
    assert.equal(checked(), "Custom");

    const before = changes.length;
    await type(to(), "2026-11-20");
    assert.equal(changes.length, before, "a reversed range is not handed over");
    assert.match(host.querySelector('[role="alert"]').textContent, /on or before/);
    assert.equal(to().getAttribute("aria-invalid"), "true");

    await type(to(), "");
    assert.equal(changes.length, before, "an empty To is not handed over");
    assert.match(host.querySelector('[role="alert"]').textContent, /Choose a To date/);

    await type(to(), "2026-12-05");
    same(changes.at(-1), { preset: "custom", fromDate: "2026-12-01", toDate: "2026-12-05" });
    assert.equal(host.querySelector('[role="alert"]'), null, "the message clears once the range is valid");
    same([from().getAttribute("max"), to().getAttribute("min")], ["2026-12-05", "2026-12-01"], "From can't pass To and vice versa");

    await act(async () => radio("Today").dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
    same([changes.at(-1), from().value, to().value], [{ preset: "today" }, "2026-12-08", "2026-12-08"]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
