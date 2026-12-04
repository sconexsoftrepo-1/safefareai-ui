// Alarm severity integration (backend change of 2026-12-03; docs/contracts/alarm-severity-2026-12-03.txt):
// the shared model, the SeverityBadge, the numeric GET /alerts filter, alarm types filtered by severity, report cells
// and backward compatibility with payloads from a backend without `severityName`. Notification counts, the bell and the
// critical toast are covered in tests/notifications-dropdown.test.cjs. MOCKED ONLY: every request goes to a stub.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { createRealm } = require("./helpers/load-ts.cjs");
const { MemoryStorage, createLockManager } = require("./helpers/browser-fakes.cjs");

const same = (got, want, msg) => assert.equal(JSON.stringify(got), JSON.stringify(want), msg);
const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");

const ui = createRealm(
  { process: { env: {} } },
  { react: React, "react/jsx-runtime": require("react/jsx-runtime"), "lucide-react": require("lucide-react"), clsx: require("clsx"), "tailwind-merge": require("tailwind-merge") }
);
const sev = ui.require("features/drive-vision/utils/severity");
const { SeverityBadge } = ui.require("components/drive-vision/shared/severity-badge");
const html = (props) => renderToStaticMarkup(React.createElement(SeverityBadge, props));
const alertsModel = ui.require("components/drive-vision/alerts/alerts-model");

function serviceRealm(respond = () => [200, { code: 200, msg: "Success", data: [] }]) {
  const storage = new MemoryStorage();
  storage.setItem("safefare:session:v1", JSON.stringify({ accessToken: "a.b.c", tokenType: "Bearer", accessExpiresAt: Date.now() + 600_000, refreshToken: "r", refreshExpiresAt: null }));
  const calls = [];
  async function fetch(url, init = {}) {
    const u = new URL(url);
    calls.push({ method: init.method ?? "GET", path: u.pathname.replace("/api/v1", ""), search: u.search, params: [...u.searchParams.entries()] });
    const [status, body] = await respond();
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }
  const sink = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, () => {}]));
  const realm = createRealm(
    { console: sink, sessionStorage: storage, navigator: { locks: createLockManager() }, fetch, AbortSignal, AbortController, performance, crypto: globalThis.crypto, atob, structuredClone, URL, process: { env: { NODE_ENV: "test", NEXT_PUBLIC_API_BASE_URL: "http://api.test" } } },
    { react: { useSyncExternalStore: () => undefined, useMemo: (f) => f(), useCallback: (f) => f, useEffect() {}, useRef: () => ({}), useState: () => [] } }
  );
  return { calls, fleet: realm.require("features/drive-vision/api/fleet-service"), alerts: realm.require("features/drive-vision/api/alert-service").alertService, model: realm.require("components/drive-vision/alerts/alerts-model") };
}

// ── 1. Mappings ─────────────────────────────────────────────────────────────

test("SV mapping: 1 CRITICAL, 2 MODERATE, 3 GENERAL, 4 NOTICE, with user-facing labels; nothing else maps", () => {
  same([1, 2, 3, 4].map(sev.severityNameFromNumber), ["CRITICAL", "MODERATE", "GENERAL", "NOTICE"]);
  same(sev.SEVERITY_NAMES.map((n) => sev.SEVERITY_NUMBER[n]), [1, 2, 3, 4]);
  same(sev.SEVERITY_NAMES.map((n) => sev.SEVERITY_LABEL[n]), ["Critical", "Moderate", "General", "Notice"]);
  for (const v of [0, 5, 2.5, "1", null, undefined, NaN]) assert.equal(sev.severityNameFromNumber(v), null, String(v));
  for (const v of ["critical", "HIGH", "", null, 1]) assert.equal(sev.parseSeverityName(v), null, String(v));
  same([1, 2, 3, 4, 9].map(alertsModel.severityLabel), ["Critical", "Moderate", "General", "Notice", "Level 9"], "the Alerts label is the shared one");
});

// ── 2–5. Badge, fallback, null ──────────────────────────────────────────────

test("SV badge: Critical solid red with icon, Moderate orange, General blue, Notice grey", () => {
  const critical = html({ severityName: "CRITICAL", severity: 1 });
  assert.match(critical, /data-severity="CRITICAL"/);
  assert.match(critical, /bg-danger/);
  assert.match(critical, /text-white/);
  assert.match(critical, /<svg/, "an icon: prominent, never colour alone");
  assert.match(critical, />Critical</);
  for (const [name, cls, label] of [["MODERATE", "bg-serious-soft", "Moderate"], ["GENERAL", "bg-info-soft", "General"], ["NOTICE", "bg-surface-muted", "Notice"]]) {
    const h = html({ severityName: name });
    assert.match(h, new RegExp(`data-severity="${name}"`));
    assert.match(h, new RegExp(cls), name);
    assert.match(h, new RegExp(`>${label}<`));
  }
  assert.match(html({ severityName: "GENERAL", size: "md" }), /text-xs/, "regular size");
  assert.match(html({ severityName: "GENERAL" }), /text-\[11px\]/, "compact size (default)");
});

test("SV fallback: severityName wins; the number is used only when the field is absent or unknown", () => {
  same(sev.resolveSeverity({ severityName: "MODERATE", severity: 3 }), { name: "MODERATE", label: "Moderate", tone: "serious", source: "name" });
  same(sev.resolveSeverity({ severity: 1 }), { name: "CRITICAL", label: "Critical", tone: "danger", source: "number" }, "older backend: no severityName");
  same(sev.resolveSeverity({ severityName: "UNKNOWN_VALUE", severity: 2 }).name, "MODERATE");
  assert.match(html({ severity: 4 }), /data-severity="NOTICE"/);
});

test("SV null AI alarm severity: never critical or any level — a dash, a neutral 'Unclassified', or nothing", () => {
  for (const src of [{ severity: null, severityName: null }, { severity: 1, severityName: null }, { severity: undefined }, {}, null]) assert.equal(sev.resolveSeverity(src), null, JSON.stringify(src));
  const dash = html({ severity: null, severityName: null });
  assert.match(dash, /data-severity="UNCLASSIFIED"/);
  assert.match(dash, /—/);
  assert.doesNotMatch(dash, /Critical|bg-danger/);
  assert.match(html({ severityName: null, unknown: "badge" }), />Unclassified</);
  assert.equal(html({ severityName: null, unknown: "hide" }), "");
});

test("SV AlertRow display: list, detail, history list, event drawer, dashboards, driver, journey, notifications use the shared badge", () => {
  const uses = {
    "components/drive-vision/alerts/incidents.tsx": [/<SeverityBadge severityName=\{a\.severityName\} severity=\{a\.severity\} \/>/, /<SeverityBadge severityName=\{alert\.severityName\} severity=\{alert\.severity\} size="md" \/>/],
    "components/drive-vision/alerts/alerts-page.tsx": [/<SeverityBadge severityName=\{a\.severityName\} severity=\{a\.severity\} \/>/],
    "components/drive-vision/alerts/event-detail-drawer.tsx": [/<SeverityBadge severityName=\{alarm\.severityName\} severity=\{alarm\.severity\}/],
    "components/drive-vision/dashboard/live-activity-list.tsx": [/<SeverityBadge severityName=\{a\.severityName\} severity=\{a\.severity\} unknown="hide" \/>/],
    "components/drive-vision/dashboard/platform-dashboard.tsx": [/<SeverityBadge severityName=\{a\.severityName\} severity=\{a\.severity\} unknown="hide" \/>/],
    "components/drive-vision/drivers/drivers-page.tsx": [/<SeverityBadge severityName=\{e\.severityName\} severity=\{e\.severity\} unknown="hide" \/>/],
    "components/drive-vision/operations/journey-detail.tsx": [/<SeverityBadge severityName=\{a\.severityName\} severity=\{a\.severity\} unknown="hide" \/>/],
    "components/drive-vision/app-shell/notification-center.tsx": [/<SeverityBadge severityName=\{severity\.name\} unknown="hide" \/>/],
  };
  for (const [file, res] of Object.entries(uses)) for (const re of res) assert.match(read(file), re, file);
  // One mapping: no screen keeps its own number → colour / label table.
  for (const file of Object.keys(uses)) assert.doesNotMatch(read(file), /severity === 1 \?|severity === 2 \?|"Severe"/, file);
  assert.doesNotMatch(read("components/drive-vision/alerts/incidents.tsx"), /function SeverityBadge/, "the local badge is gone");
});

// ── 12. Numeric alert filter ────────────────────────────────────────────────

test("SV alert filter: the URL keeps sev=1,2; GET /alerts sends numeric severity values, never names", async () => {
  const view = alertsModel.parseAlertsView(new URLSearchParams("kind=incidents&sev=2,1,9,x,2"));
  same(view.severities, [1, 2], "valid, de-duplicated, ascending");
  assert.equal(alertsModel.alertsSearch(view), "?kind=incidents&sev=1%2C2");
  assert.equal("severities" in alertsModel.parseAlertsView(new URLSearchParams("kind=incidents")), false, "default view unchanged");
  same(alertsModel.incidentQuery(view, new Date(), { openOnly: false, keyword: "" }).severity, [1, 2]);
  assert.equal(alertsModel.incidentQuery(alertsModel.parseAlertsView(new URLSearchParams("")), new Date(), { openOnly: false, keyword: "" }).severity, undefined, "no filter → no parameter");
  const s = serviceRealm();
  await s.alerts.listAlerts(s.model.incidentQuery(view, new Date(), { openOnly: true, keyword: "", kind: "AI" }));
  const params = s.calls[0].params;
  same(params.filter(([k]) => k === "severity").map(([, v]) => v), ["1", "2"]);
  assert.ok(!s.calls[0].search.includes("CRITICAL") && !s.calls[0].search.includes("MODERATE"));
  same(params.filter(([k]) => ["kind", "openOnly", "pageNumber", "pageSize"].includes(k)), [["kind", "AI"], ["openOnly", "true"], ["pageNumber", "1"], ["pageSize", "20"]], "other filters unchanged");
  same(sev.severityFilterValues(["1", 2, "CRITICAL", 0, 5, 3.5, null]), [1, 2]);
});

// ── 13. Alarm types by severity ─────────────────────────────────────────────

test("SV alarm types: ?severity=1 · 1,2 · with active / category; absent when not asked; invalid values never sent", async () => {
  const s = serviceRealm(() => [200, { code: 200, msg: "Success", data: [{ id: 7, code: "FCW", label: "Forward collision", defaultSeverity: 1, severityName: "CRITICAL", active: true }] }]);
  const list = await s.fleet.fleetService.alarmTypes({ severity: [1] });
  await s.fleet.fleetService.alarmTypes({ severity: [2, 1] });
  await s.fleet.fleetService.alarmTypes({ severity: [1], active: true });
  await s.fleet.fleetService.alarmTypes({ severity: [1], category: 2 });
  await s.fleet.fleetService.alarmTypes();
  await s.fleet.fleetService.alarmTypes({ severity: [0, 5, 9] });
  same(s.calls.map((c) => `${c.path}${decodeURIComponent(c.search)}`), [
    "/reference/alarm-types?severity=1",
    "/reference/alarm-types?severity=1,2",
    "/reference/alarm-types?active=true&severity=1",
    "/reference/alarm-types?category=2&severity=1",
    "/reference/alarm-types",
    "/reference/alarm-types",
  ]);
  same([list.items[0].label, list.items[0].severityName], ["Forward collision", "CRITICAL"], "label shown, severityName from the API");
  same(s.fleet.alarmTypeParams({ category: 1, active: false, severity: [] }), { category: 1, active: false });
  const page = read("components/drive-vision/alerts/alerts-page.tsx");
  assert.match(page, /fleetService\.alarmTypes\(\{ severity: severities \}\)/, "the alarm-type picker narrows by the chosen severities");
  assert.match(page, /useApiQuery\("alerts:alarm-types", \(\) => fleetService\.alarmTypes\(\)\)/, "labels still come from the full list");
});

// ── 14. Backward compatibility and reports ──────────────────────────────────

test("SV older payloads: no severityName anywhere still shows the right level; the report Severity cell stays numeric", () => {
  const reports = ui.require("components/drive-vision/reports/trip-reports-model");
  assert.equal(reports.fmtSeverity(1), "1 · Critical");
  assert.equal(reports.fmtSeverity(3, "GENERAL"), "3 · General");
  assert.equal(reports.fmtSeverity(3, "CRITICAL"), "3 · Critical", "label from the backend name, number unchanged");
  assert.equal(reports.fmtSeverity(null, "CRITICAL"), "—", "a name alone never invents a number");
  same(reports.SEVERITY_OPTIONS.map((o) => o.value), ["any", "1", "2", "3", "4"], "trip report filter still sends numbers");
  const dash = ui.require("components/drive-vision/dashboard/platform-dashboard-model");
  assert.match(dash.alertChip(1), /danger/);
  assert.match(dash.alertChip(3, "CRITICAL"), /danger/);
  assert.match(dash.alertChip(null, null), /surface-sunken/);
});

test("SV boundaries: no client-side severity derivation, safety score untouched, mobile endpoints untouched", () => {
  const model = read("features/drive-vision/utils/severity.ts");
  assert.doesNotMatch(model, /alarmTypeId|alarmName|speedKmh|penalty|score/i, "severity comes only from severityName / severity");
  assert.doesNotMatch(read("components/drive-vision/operations/my-work-page.tsx"), /severity-badge|resolveSeverity/, "driver app untouched");
});
