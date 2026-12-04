// Alerts & Events timestamps (GET /alerts, /alerts/{id}, GET /alarms/ai|routine) carry an explicit offset
// ("2026-11-17T18:30:32+05:30"). The shared formatter honours that offset as sent and shows the instant in
// Asia/Kolkata as "17 Nov 2026, 6:30 PM", whatever the browser's time zone. No extra 5 h 30 m.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { createRealm } = require("./helpers/load-ts.cjs");

const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));
const fixture = require("./fixtures/alerts-offset-2026-11-17.json");
const realm = createRealm({ Intl, Date });
const t = () => realm.require("features/drive-vision/utils/alert-ist-time");

test("fixture: each +05:30 alarmTime shows its own IST wall clock (no second 5 h 30 m shift)", () => {
  for (const [api, ui] of Object.entries(fixture.expected)) assert.equal(t().formatAlertTimestamp(api), ui, api);
  for (const row of fixture.list.data) assert.equal(t().formatAlertTimestamp(row.alarmTime), fixture.expected[row.alarmTime]);
});

test("grid and detail drawer: the same alert gives identical text from the list and detail responses", () => {
  const detail = fixture.detail.data.alert;
  const row = fixture.list.data.find((r) => r.id === detail.id);
  assert.equal(t().formatAlertTimestamp(row.alarmTime), t().formatAlertTimestamp(detail.alarmTime));
  assert.equal(t().formatAlertTimestamp(detail.alarmTime), "17 Nov 2026, 6:30 PM");
  assert.equal(detail.alarmTime, "2026-11-17T18:30:32+05:30", "the API value itself is not rewritten");
});

test("other offsets are honoured and shown in IST; Z is UTC; no offset is read as IST", () => {
  assert.equal(t().formatAlertTimestamp("2026-11-17T13:00:32Z"), "17 Nov 2026, 6:30 PM");
  assert.equal(t().formatAlertTimestamp("2026-11-17T13:00:32.123+00:00"), "17 Nov 2026, 6:30 PM");
  assert.equal(t().formatAlertTimestamp("2026-11-17T08:00:32-05:00"), "17 Nov 2026, 6:30 PM");
  assert.equal(t().formatAlertTimestamp("2026-11-17T18:30:32+0530"), "17 Nov 2026, 6:30 PM");
  assert.equal(t().formatAlertTimestamp("2026-11-17T18:30:32"), "17 Nov 2026, 6:30 PM", "no offset = IST wall clock");
  assert.equal(t().formatAlertTimestamp("2026-11-17T00:05:00+05:30"), "17 Nov 2026, 12:05 AM");
  assert.equal(t().formatAlertTimestamp("2026-11-17T12:00:00+05:30"), "17 Nov 2026, 12:00 PM");
  assert.equal(t().formatAlertTimestamp("2026-11-17T23:59:59+05:30"), "17 Nov 2026, 11:59 PM", "stays on its own day");
  assert.equal(t().formatAlertTimestamp("2026-12-31T23:30:00+05:30"), "31 Dec 2026, 11:30 PM", "not pushed into 2027");
  assert.equal(t().formatAlertTimestamp("2026-12-31T20:00:00Z"), "1 Jan 2027, 1:30 AM", "a UTC instant crosses into the IST new year");
  assert.equal(t().formatAlertTimestamp("2026-11-07T09:05:00+05:30"), "7 Nov 2026, 9:05 AM");
});

test("instant and ISO use the offset as sent", () => {
  assert.equal(t().alertInstant("2026-11-17T18:30:32+05:30"), Date.parse("2026-11-17T13:00:32Z"));
  assert.equal(t().alertIso("2026-11-17T18:30:32+05:30"), "2026-11-17T13:00:32.000Z");
  assert.equal(t().alertInstant("2026-11-17T18:30:32"), Date.parse("2026-11-17T18:30:32+05:30"));
});

test("null, undefined and invalid timestamps give the dash and never throw", () => {
  for (const bad of [null, undefined, "", "garbage", "2026-02-30T10:00:00+05:30", "2026-11-17T24:00:00+05:30", "2026-11-17T18:30:32+15:00", "2026-11-17T18:30:32+05:75", "2026-11-17", 1763382032000, {}]) {
    assert.equal(t().alertInstant(bad), null, String(bad));
    assert.equal(t().formatAlertTimestamp(bad), "—", String(bad));
    assert.equal(t().alertRelative(bad, new Date()), "—", String(bad));
    assert.equal(t().alertIso(bad), undefined, String(bad));
  }
});

test("relative labels and sorting use the real instant", () => {
  const now = new Date(Date.parse("2026-11-17T18:35:32+05:30"));
  assert.equal(t().alertRelative("2026-11-17T18:30:32+05:30", now), "5 min ago", "would read '5 h ago' with a double shift");
  const rows = [...fixture.list.data, { id: 1, alarmTime: null }, { id: 2, alarmTime: "2026-11-17T13:05:00Z" }];
  const key = (r) => t().alertInstant(r.alarmTime) ?? Number.NEGATIVE_INFINITY;
  same([...rows].sort((a, b) => key(b) - key(a)).map((r) => r.id), [2, 2488, 2487, 2486, 2485, 1], "newest first; missing last");
});

test("the browser's time zone does not change the IST display", () => {
  const script = [
    `const { createRealm } = require(${JSON.stringify(path.join(__dirname, "helpers", "load-ts.cjs"))});`,
    `const f = createRealm({ Intl, Date }).require("features/drive-vision/utils/alert-ist-time");`,
    `const inputs = ${JSON.stringify(Object.keys(fixture.expected))};`,
    `console.log(JSON.stringify({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, out: inputs.map((v) => f.formatAlertTimestamp(v)) }));`,
  ].join("\n");
  for (const tz of ["UTC", "America/New_York", "Asia/Tokyo", "Asia/Kolkata", "Pacific/Kiritimati"]) {
    const r = spawnSync(process.execPath, ["-e", script], { env: { ...process.env, TZ: tz }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const { tz: seen, out } = JSON.parse(r.stdout.trim());
    assert.equal(seen === "Asia/Calcutta" ? "Asia/Kolkata" : seen, tz, `child process really ran in ${tz}`);
    same(out, Object.values(fixture.expected));
  }
});

test("scope: every Alerts & Events timestamp uses the shared formatter; the reports and generic helpers don't", () => {
  const incidents = read("components/drive-vision/alerts/incidents.tsx");
  assert.match(incidents, /alertService\.listAlerts\(/);
  assert.equal((incidents.match(/formatAlertTimestamp\((a|alert)\.alarmTime\)/g) ?? []).length, 3, "grid, drawer subtitle, Alarm time row");
  for (const re of [/alertRelative\(a\.alarmTime, shownAt\)/, /formatAlertTimestamp\(alert\.endedAt\)/, /formatAlertTimestamp\(alert\.handledAt\)/, /formatAlertTimestamp\(a\.createdAt\)/]) assert.match(incidents, re);
  assert.doesNotMatch(incidents, /formatLocalDateTime|formatDateTime\(|formatRelative\(/, "no browser-time-zone or generic formatting left");
  const history = read("components/drive-vision/alerts/alerts-page.tsx");
  assert.match(history, /formatAlertTimestamp\(a\.alarmTime\)/);
  assert.match(history, /alertRelative\(a\.alarmTime, now\)/);
  const drawer = read("components/drive-vision/alerts/event-detail-drawer.tsx");
  assert.match(drawer, /formatAlertTimestamp\(alarm\.alarmTime\)/);
  assert.match(drawer, /formatAlertTimestamp\(alarm\.endedAt\)/);
  for (const f of ["components/drive-vision/alerts/alerts-page.tsx", "components/drive-vision/alerts/event-detail-drawer.tsx"]) assert.doesNotMatch(read(f), /formatLocalDateTime/, f);
  const platform = read("components/drive-vision/dashboard/platform-dashboard.tsx");
  assert.match(platform, /dateTime=\{alertIso\(a\.alarmTime\)\}/);
  assert.match(platform, /alertRelative\(a\.alarmTime, now\)/);
  const helper = read("features/drive-vision/utils/alert-ist-time.ts");
  assert.match(helper, /timeZone: ALERT_TIME_ZONE/);
  assert.doesNotMatch(helper, /19800|330 \* 60|5\.5 \* 3600|getTimezoneOffset/, "no manual 5 h 30 m arithmetic or browser offset");
  assert.doesNotMatch(helper, /formatTripReportTimestamp|trip-report/, "independent of the reports formatter");
  for (const f of ["components/drive-vision/reports/trip-report-sections.ts", "features/drive-vision/utils/format.ts"]) assert.doesNotMatch(read(f), /alert-ist-time|formatAlertTimestamp/, f);
});
