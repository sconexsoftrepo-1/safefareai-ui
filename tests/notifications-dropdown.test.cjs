// Notifications dropdown redesign: compact cards built from `details`, no repeated vehicle / alarm / time / body,
// server-provided counts, All-tab merge without duplicates, and every existing action (open, mark read, mark all).
// MOCKED ONLY: the poll payload is tests/fixtures/notifications-poll-2026-11-18.json; every request goes to a stub.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const { createRealm } = require("./helpers/load-ts.cjs");
const { MemoryStorage, createLockManager } = require("./helpers/browser-fakes.cjs");
const { IDENTITIES } = require("./helpers/identities.cjs");

const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));
const FIXTURE = require("./fixtures/notifications-poll-2026-11-18.json");
const clone = (v) => JSON.parse(JSON.stringify(v));

// ── jsdom + React ───────────────────────────────────────────────────────────

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/drive-vision/overview", pretendToBeVisual: true });
const { window } = dom;
for (const key of ["window", "document", "HTMLElement", "Element", "Node", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "CustomEvent", "Event", "DocumentFragment", "NodeFilter", "HTMLFormElement", "HTMLSelectElement", "HTMLInputElement"]) {
  Object.defineProperty(globalThis, key, { value: key === "window" ? window : window[key], configurable: true, writable: true });
}
Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.HTMLElement.prototype.scrollTo = () => {};
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLElement.prototype.hasPointerCapture = () => false;
window.HTMLElement.prototype.releasePointerCapture = () => {};
window.ResizeObserver = globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");

// ── Stub backend ────────────────────────────────────────────────────────────

let requests = [];
let handlers = {};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const envelope = (data, total = null) => json(200, { code: 200, msg: "Success", data, total, extend: null });
async function stubFetch(url, init = {}) {
  const u = new URL(String(url), "http://localhost:3000");
  const req = { method: init.method ?? "GET", host: u.host, route: u.pathname.replace(/^\/api\/v1/, ""), query: Object.fromEntries(u.searchParams) };
  requests.push(req);
  for (const [pattern, fn] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(`${req.method} ${req.route}`)) return fn(req);
  return envelope({});
}
const bff = () => requests.filter((r) => r.host === "api.test");
const writes = () => bff().filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.route}${Object.keys(r.query).length ? `?${new URLSearchParams(r.query)}` : ""}`);

let toasts = [];
let pushes = [];
let currentAccess = null;
let ui;
function buildRealm() {
  const storage = new MemoryStorage();
  const session = JSON.stringify({ accessToken: "a.b.c", tokenType: "Bearer", accessExpiresAt: Date.now() + 3_600_000, refreshToken: "r", refreshExpiresAt: null });
  storage.setItem("safefare:session:v1", session);
  window.sessionStorage.setItem("safefare:session:v1", session);
  const sink = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, () => {}]));
  const record = (kind) => (title, opts) => toasts.push({ kind, title, description: opts?.description });
  const modules = {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "motion/react": { motion: new Proxy({}, { get: (_, tag) => tag }), AnimatePresence: ({ children }) => children, useReducedMotion: () => true },
    "radix-ui": require("radix-ui"),
    "lucide-react": require("lucide-react"),
    clsx: require("clsx"),
    "tailwind-merge": require("tailwind-merge"),
    "class-variance-authority": require("class-variance-authority"),
    "next/navigation": { useSearchParams: () => new URLSearchParams(), usePathname: () => "/drive-vision/overview", useRouter: () => ({ push: (h) => pushes.push(h), replace() {}, back() {} }) },
    "next/link": { __esModule: true, default: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children) },
    sonner: { toast: Object.assign(record("message"), { success: record("success"), error: record("error"), info: record("info"), warning: record("warning") }), Toaster: () => null },
    "next-themes": { useTheme: () => ({ theme: "light" }) },
    "@/features/drive-vision/access/use-access": { useAccess: () => currentAccess, useActionGate: () => ({ allowed: true, tenantBlocked: false }), useCan: () => false },
  };
  const globals = {
    console: sink,
    fetch: (...a) => stubFetch(...a),
    AbortController,
    AbortSignal,
    Response,
    Request,
    Headers,
    URL,
    URLSearchParams,
    DOMException,
    sessionStorage: storage,
    localStorage: new MemoryStorage(),
    navigator: { locks: createLockManager() },
    performance,
    crypto: globalThis.crypto,
    atob,
    btoa,
    structuredClone,
    queueMicrotask,
    Intl,
    Date,
    process: { env: { NODE_ENV: "test", NEXT_PUBLIC_API_BASE_URL: "http://api.test", NEXT_PUBLIC_PYTHON_API_BASE_URL: "https://py.test/safe-fare-python" } },
  };
  ui = createRealm({ ...globals, window, document: window.document, HTMLElement: window.HTMLElement }, modules);
}
buildRealm();

const model = () => ui.require("components/drive-vision/app-shell/notifications-model");
const accessFor = (raw) => ui.require("features/drive-vision/access/access-policy").computeAccess(ui.require("features/drive-vision/access/identity").readIdentity(raw), undefined, { selectedTenantId: null });

const roots = [];
test.afterEach(async () => {
  while (roots.length) {
    const root = roots.pop();
    await act(async () => root.unmount());
  }
  window.document.body.innerHTML = "";
  requests = [];
  handlers = {};
  toasts = [];
  pushes = [];
});

const settle = async (rounds = 12) => {
  for (let i = 0; i < rounds; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const $ = (s) => window.document.querySelector(s);
const $$ = (s) => [...window.document.querySelectorAll(s)];
const text = (el = window.document.body) => el.textContent.replace(/\s+/g, " ");
const click = async (el) => {
  assert.ok(el, "element to click");
  await act(async () => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
  await settle();
};
const row = (id) => $(`[data-notification="${id}"]`);

function backend({ poll = FIXTURE, list = [], listTotal } = {}) {
  handlers["GET /notifications/poll"] = typeof poll === "function" ? poll : () => json(200, clone(poll));
  handlers["GET /notifications"] = () => envelope(clone(list), listTotal ?? list.length);
  handlers["POST /notifications/\\d+/(read|unread)"] = (r) => envelope({ id: Number(r.route.split("/")[2]), read: r.route.endsWith("/read") });
  handlers["POST /notifications/read-all"] = () => envelope({ updated: 3 });
}

async function openBell(raw = IDENTITIES.tenantAdmin) {
  currentAccess = accessFor(raw);
  const nc = ui.require("components/drive-vision/app-shell/notification-center");
  const host = window.document.createElement("div");
  window.document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(React.createElement(nc.NotificationCenter)));
  await settle();
  await click($('[data-testid="notification-bell"]'));
}

// ── Pure presentation helpers ───────────────────────────────────────────────

const ai = () => clone(FIXTURE.data.aiEvents.items[0]);
const routine = () => clone(FIXTURE.data.alarm.items[0]);
const assigned = () => clone(FIXTURE.data.alarm.items[1]);
const NOW = new Date("2026-11-18T15:53:24+05:30");

test("title: details.alarmName, never the vehicle-prefixed title; prefix stripped when only the title exists", () => {
  assert.equal(model().notificationTitle(ai()), "Not Looking Ahead For A Long Time");
  assert.equal(model().notificationTitle({ ...ai(), details: { ...ai().details, alarmName: " " } }), "Not Looking Ahead For A Long Time", "prefix stripped");
  assert.equal(model().notificationTitle(assigned()), "Alert assigned", "no details: the title as sent");
  assert.equal(model().notificationTitle({ id: 1, type: "AI_EVENT" }), "AI Event");
  assert.equal(model().notificationTitle({ id: 1 }), "Notification");
});

test("subtitle: vehicle once, then AI Event / Routine Alarm; never the terminal or the raw body", () => {
  assert.equal(model().notificationSubtitle(ai()), "AP31Z0044 · AI Event");
  assert.equal(model().notificationSubtitle(routine()), "TS09AB1234 · Routine Alarm");
  for (const n of [ai(), routine()]) {
    const shown = [model().notificationTitle(n), model().notificationSubtitle(n)].join(" | ");
    assert.equal(shown.split(n.details.deviceName).length - 1, 1, "vehicle once");
    assert.ok(!shown.includes(n.details.terminalNo), "no terminal");
    assert.ok(!shown.includes(n.body), "no raw body");
  }
  assert.equal(model().notificationKindLabel({ ...ai(), details: { ...ai().details, kind: undefined } }), "AI Event", "from the type when kind is missing");
});

test("missing details: the body is the fallback, but not when it only repeats the title", () => {
  assert.equal(model().notificationSubtitle(assigned()), "An alert was assigned to you");
  assert.equal(model().notificationSubtitle({ id: 1, title: "Sensor offline", body: "Sensor offline" }), null);
  assert.equal(model().notificationSubtitle({ id: 1, title: "X", details: {} }), null);
});

test("event time: vendorAlarmTime digits as sent (3:51 PM, no ±5:30), date added only when not today", () => {
  same(model().notificationTime(ai(), NOW), { text: "3:51 PM", iso: "2026-11-18T10:21:20.000Z" });
  assert.equal(model().notificationTime(ai(), new Date("2026-11-19T09:00:00+05:30")).text, "18 Nov, 3:51 PM");
  assert.equal(model().notificationTime(ai(), new Date("2027-01-02T09:00:00+05:30")).text, "18 Nov 2026, 3:51 PM");
  const late = { ...ai(), details: { ...ai().details, vendorAlarmTime: "2026-11-18 23:59:59", alarmTime: "2026-11-18T23:59:59Z" } };
  assert.equal(model().notificationTime(late, NOW).text, "11:59 PM", "the Z-suffixed alarmTime is not used");
  assert.equal(model().notificationTime({ ...ai(), details: { ...ai().details, vendorAlarmTime: "2026-11-18 00:05:00" } }, NOW).text, "12:05 AM");
});

test("event time fallback: no vendor time → createdAt with its own offset, shown in IST; nothing → null", () => {
  assert.equal(model().notificationTime(assigned(), NOW).text, "3:00 PM");
  assert.equal(model().notificationTime({ id: 1, createdAt: "2026-11-18T09:30:00Z" }, NOW).text, "3:00 PM", "UTC instant in IST");
  assert.equal(model().notificationTime({ id: 1, createdAt: "garbage" }, NOW), null);
  assert.equal(model().notificationTime({ id: 1 }, NOW), null);
  assert.equal(model().notificationTime({ ...ai(), details: { ...ai().details, vendorAlarmTime: "bad" } }, NOW).text, "3:51 PM", "invalid vendor text → createdAt");
});

test("age: from createdAt with +05:30 honoured (no 5 h 30 m error)", () => {
  assert.equal(model().notificationAge(ai(), NOW), "2 min ago");
  assert.equal(model().notificationAge({ id: 1, createdAt: "2026-11-18T10:21:24Z" }, NOW), "2 min ago", "same instant written in UTC");
  assert.equal(model().notificationAge({ id: 1 }, NOW), null);
});

test("severity: backend severityName first, numeric fallback for older builds, null stays unclassified", () => {
  const sev = (n) => model().notificationSeverity(n);
  same(sev({ severityName: "CRITICAL", severity: 1 }), { name: "CRITICAL", label: "Critical", tone: "danger", source: "name" });
  same(sev({ severityName: "NOTICE", severity: 3 }).name, "NOTICE", "the name wins over the number");
  same([1, 2, 3, 4].map((s) => sev({ severity: s }).label), ["Critical", "Moderate", "General", "Notice"], "older payload: mapped from the number");
  same(sev({ severity: 2 }).source, "number");
  for (const n of [{ severity: undefined }, { severity: 9 }, { severity: null, severityName: null }, { severity: 1, severityName: null }, { type: "DISPATCH" }]) assert.equal(sev(n), null, JSON.stringify(n));
});

test("All merge: each id once, newest createdAt first, undated last", () => {
  const merged = model().mergeNotifications([ai(), routine()], [ai(), assigned(), { id: 1, title: "undated" }], null, [{ ...routine(), title: "dupe" }]);
  same(merged.map((n) => n.id), [9101, 9050, 9049, 1]);
  assert.equal(merged.find((n) => n.id === 9050).title, "TS09AB1234:Overspeed", "first copy wins");
});

// ── Rendered dropdown ───────────────────────────────────────────────────────

test("header and tabs use server counts: 720 unread (not 709 + 10), AI Events 709, Alarms 10", async () => {
  backend();
  await openBell();
  assert.equal($('[data-testid="notification-unread-total"]').textContent, "720 unread");
  assert.equal($('[data-testid="notification-badge"]').textContent, "99+");
  same($$("[role=tab][data-tab]").map((b) => b.getAttribute("data-tab")).filter((t) => t !== "Maintenance"), ["AI Events", "Alarms", "All"]);
  same($$('[data-testid="notification-tab-count"]').map((s) => s.textContent), ["709", "10"]);
  assert.equal($('[role=tab][aria-selected="true"]').getAttribute("data-tab"), "AI Events");
});

test("AI card: clean title, 'AP31Z0044 · AI Event', one time line; no terminal, body, raw ISO or repeated vehicle", async () => {
  backend();
  await openBell();
  const li = row(9101);
  assert.equal(li.querySelector('[data-testid="notification-title"]').textContent, "Not Looking Ahead For A Long Time");
  assert.equal(li.querySelector('[data-testid="notification-subtitle"]').textContent, "AP31Z0044 · AI Event");
  assert.match(li.querySelector('[data-testid="notification-time"]').textContent, /^(\d{1,2} Nov( 2026)?, )?3:51 PM · (\d+ (min|h|d) ago|just now)$/);
  const t = text(li);
  assert.equal(t.split("AP31Z0044").length - 1, 1, "vehicle once");
  assert.equal(t.split("Not Looking Ahead").length - 1, 1, "alarm name once");
  assert.equal(t.split("3:51").length - 1, 1, "event time once");
  for (const gone of ["13600000044", "2026-11-18 15:51:20", "2026-11-18T", "AP31Z0044:", "AI Event · AI Event"]) assert.ok(!t.includes(gone), gone);
  assert.equal(li.querySelectorAll("time").length, 1);
});

test("severity badge only where useful; read vs unread styling", async () => {
  backend({ list: [{ ...ai(), id: 1, read: true, readAt: "2026-11-18T16:00:00+05:30" }, { ...ai(), id: 2, read: false }] });
  await openBell();
  assert.equal(row(9100).querySelector("[data-severity]").getAttribute("data-severity"), "CRITICAL", "severity 1 (older payload): Critical badge");
  assert.ok(text(row(9100)).includes("Critical"));
  assert.ok(text(row(9101)).includes("General"), "severity 3: General badge");
  assert.ok(row(9100).querySelector('[data-testid="notification-unread-dot"]').className.includes("bg-danger"), "critical unread: red dot");
  const u = row(9101);
  assert.equal(u.getAttribute("data-unread"), "true");
  assert.ok(u.querySelector('[data-testid="notification-unread-dot"]'));
  assert.ok(u.querySelector('[data-testid="notification-title"]').className.includes("font-semibold"));
  assert.ok(u.className.includes("bg-brand-tint/30"));
  await click($('[data-tab="All"]'));
  const r = row(1);
  assert.equal(r.getAttribute("data-unread"), "false");
  assert.ok(!r.querySelector('[data-testid="notification-unread-dot"]'), "no dot when read");
  assert.ok(r.querySelector('[data-testid="notification-title"]').className.includes("font-normal"));
  assert.ok(!r.className.includes("bg-brand-tint"));
  assert.equal(r.querySelector('[data-testid="notification-toggle-read"]').getAttribute("aria-label"), "Mark as unread");
});

test("tabs filter: Alarms shows the routine alarm and the details-less fallback; All merges without duplicates", async () => {
  backend({ list: [ai(), routine(), ai(), { ...assigned(), read: true }] });
  await openBell();
  same($$("[data-notification]").map((li) => li.getAttribute("data-notification")), ["9101", "9100"]);
  await click($('[data-tab="Alarms"]'));
  same($$("[data-notification]").map((li) => li.getAttribute("data-notification")), ["9050", "9049"]);
  assert.equal(row(9050).querySelector('[data-testid="notification-subtitle"]').textContent, "TS09AB1234 · Routine Alarm");
  assert.equal(row(9049).querySelector('[data-testid="notification-title"]').textContent, "Alert assigned");
  assert.equal(row(9049).querySelector('[data-testid="notification-subtitle"]').textContent, "An alert was assigned to you", "body as fallback");
  await click($('[data-tab="All"]'));
  same($$("[data-notification]").map((li) => li.getAttribute("data-notification")), ["9101", "9050", "9049"], "9101 once, newest first");
  const listReq = bff().filter((r) => r.route === "/notifications");
  same(listReq.at(-1).query, { pageNumber: "1", pageSize: "20" }, "All: no type filter");
});

test("rendering never marks anything read; the row toggle and Mark all read use the existing endpoints and re-poll", async () => {
  backend();
  await openBell();
  same(writes(), [], "nothing written by showing the list");
  const polls = () => bff().filter((r) => r.route === "/notifications/poll").length;
  const before = polls();
  const toggle = row(9101).querySelector('[data-testid="notification-toggle-read"]');
  assert.equal(toggle.getAttribute("aria-label"), "Mark as read");
  assert.equal(toggle.getAttribute("title"), "Mark as read");
  await click(toggle);
  same(writes(), ["POST /notifications/9101/read"]);
  assert.ok(polls() > before, "re-polled after the write");
  await click($('[data-testid="notification-read-all"]'));
  same(writes(), ["POST /notifications/9101/read", "POST /notifications/read-all?type=AI_EVENT"]);
});

test("opening a card marks it read, then follows details.alarmId / refType+refId; the footer has one navigation", async () => {
  backend();
  await openBell();
  await click(row(9101).querySelector("button"));
  same(writes(), ["POST /notifications/9101/read"]);
  same(pushes, ["/drive-vision/alerts?kind=incidents&alarm=2488"]);
  await click($('[data-testid="notification-bell"]'));
  await click($('[data-tab="Alarms"]'));
  await click(row(9049).querySelector("button"));
  same(pushes.at(-1), "/drive-vision/alerts?kind=incidents&alarm=2470", "no details: refType ALARM + refId");
  await click($('[data-testid="notification-bell"]'));
  assert.ok(!$('[data-testid="notification-see-more"]'), "See more removed");
  assert.ok(![...window.document.querySelectorAll("button")].some((b) => /see more/i.test(b.textContent)));
  const links = $$('[data-testid="notification-panel"] a');
  same(links.map((a) => [a.textContent.trim(), a.getAttribute("href")]), [["Open Alerts & Events", "/drive-vision/alerts?kind=incidents"]]);
});

test("empty, error and loading states", async () => {
  backend({ poll: { code: 200, msg: "Success", data: { unreadTotal: 0, aiEvents: { unread: 0, items: [] }, alarm: { unread: 0, items: [] } } } });
  await openBell();
  assert.equal($('[role=tab][aria-selected="true"]').getAttribute("data-tab"), "All");
  assert.ok(text().includes("You're all caught up."));
  assert.equal($('[data-testid="notification-unread-total"]').textContent, "0 unread");
  assert.ok(!$('[data-testid="notification-badge"]'));
  await click($('[data-tab="AI Events"]'));
  assert.ok(text().includes("No unread AI events."));

  for (const root of roots.splice(0)) await act(async () => root.unmount());
  window.document.body.innerHTML = "";
  backend({ poll: () => json(500, { code: 500, msg: "Boom", data: null, extend: { errorCode: "INTERNAL", fieldErrors: [], requestId: "r" } }) });
  await openBell();
  await click($('[data-tab="AI Events"]'));
  assert.ok($('[data-testid="notification-list"] [role=alert]'), "error state in the list");

  for (const root of roots.splice(0)) await act(async () => root.unmount());
  window.document.body.innerHTML = "";
  backend({ poll: () => new Promise(() => {}) });
  await openBell();
  await click($('[data-tab="AI Events"]'));
  assert.ok($('[data-testid="notification-list"] [aria-busy="true"]'), "loading skeleton");
});

test("responsive panel: ~452 px wide capped to the viewport, ≤ 620 px tall, scrolling list, fixed header / tabs / footer", async () => {
  backend();
  await openBell();
  const panel = $('[data-testid="notification-panel"]');
  for (const c of ["w-[min(452px,calc(100vw-1rem))]", "max-h-[min(620px,var(--radix-popover-content-available-height))]", "flex-col", "overflow-hidden"]) assert.ok(panel.className.includes(c), c);
  const list = $('[data-testid="notification-list"]');
  for (const c of ["flex-1", "min-h-0", "overflow-y-auto"]) assert.ok(list.className.includes(c), c);
  assert.ok($("[role=tablist]").className.includes("overflow-x-auto"), "tabs scroll sideways on narrow screens");
  assert.ok($("[role=tablist]").className.includes("shrink-0"));
});

test("source: badge from unreadTotal (never summed), All via mergeNotifications, no raw body paragraph", () => {
  const nc = read("components/drive-vision/app-shell/notification-center.tsx");
  assert.match(nc, /const unread = pollQ\.data \? poll\.unreadTotal : undefined;/);
  assert.doesNotMatch(nc, /poll\.ai\.unread \+ poll\.alarm\.unread/);
  assert.match(nc, /mergeNotifications\(listItems\)/);
  assert.doesNotMatch(nc, /\{n\.body\}/, "body only through the model's fallback");
  assert.doesNotMatch(nc, /setSeeMore|notification-see-more/);
  assert.doesNotMatch(read("components/drive-vision/app-shell/notifications-model.ts"), /formatTripReportTimestamp|trip-report/);
});

// ── Severity counts (backend build of 2026-12-03) ───────────────────────────

const counts = (CRITICAL, MODERATE, GENERAL, NOTICE) => ({ CRITICAL, MODERATE, GENERAL, NOTICE });
function severityPoll({ critical = 2, aiCritical = 1, alarmCritical = 1 } = {}) {
  const p = clone(FIXTURE);
  p.data.unreadBySeverity = counts(critical, 5, 700, 720 - 705 - critical);
  p.data.aiEvents.unreadBySeverity = counts(aiCritical, 3, 700, 709 - 703 - aiCritical);
  p.data.alarm.unreadBySeverity = counts(alarmCritical, 2, 0, 10 - 2 - alarmCritical);
  p.data.aiEvents.items[0].severityName = "NOTICE";
  return p;
}
async function closeBell() {
  while (roots.length) {
    const root = roots.pop();
    await act(async () => root.unmount());
  }
  window.document.body.innerHTML = "";
}

test("poll model: global and per-tab unreadBySeverity read as sent; an older payload has none (null, not zeros)", () => {
  const poll = model().readNotificationPoll(severityPoll().data);
  same(poll.unreadBySeverity, counts(2, 5, 700, 13));
  assert.equal(Object.values(poll.unreadBySeverity).reduce((a, b) => a + b, 0), poll.unreadTotal, "global breakdown sums to unreadTotal");
  same(poll.ai.unreadBySeverity, counts(1, 3, 700, 5));
  same(poll.alarm.unreadBySeverity, counts(1, 2, 0, 7));
  assert.equal(model().criticalUnread(poll), 2, "critical from the global breakdown, not the tabs or items");
  const old = model().readNotificationPoll(FIXTURE.data);
  same([old.unreadBySeverity, old.ai.unreadBySeverity, old.alarm.unreadBySeverity], [null, null, null]);
  assert.equal(model().criticalUnread(old), null);
  same(model().readNotificationPoll({ unreadTotal: 3, unreadBySeverity: { CRITICAL: 1, MODERATE: "x" } }).unreadBySeverity, counts(1, 0, 0, 0), "missing / invalid keys read as 0");
  same(model().severitySummary(poll, "AI_EVENT"), { scope: "AI events", counts: counts(1, 3, 700, 5) });
  same(model().severitySummary(poll, "ALARM").scope, "Alarms");
  same(model().severitySummary(poll, "ALL").counts, counts(2, 5, 700, 13));
  assert.equal(model().severitySummary(old, "ALL"), null);
  assert.equal(model().severitySummary(poll, "MAINTENANCE"), null);
});

test("bell: red badge and ring only while critical unread > 0; tab counts turn red per tab; summary per tab", async () => {
  backend({ poll: severityPoll() });
  await openBell();
  const bell = $('[data-testid="notification-bell"]');
  assert.equal(bell.getAttribute("data-critical"), "true");
  assert.match(bell.getAttribute("aria-label"), /720 unread, 2 critical/);
  assert.ok($('[data-testid="notification-badge"]').className.includes("bg-danger"));
  same($$('[data-testid="notification-tab-count"]').map((s) => s.getAttribute("data-critical")), ["true", "true"]);
  assert.ok($('[data-testid="notification-severity-summary"]').textContent.startsWith("AI events:"), "the active tab's own breakdown");
  same($$("[data-severity-count]").map((e) => e.textContent.trim()), ["1 Critical", "3 Moderate", "700 General", "5 Notice"]);
  assert.equal(row(9101).querySelector("[data-severity]").getAttribute("data-severity"), "NOTICE", "severityName wins over severity 3");
  await click($('[data-tab="Alarms"]'));
  assert.ok($('[data-testid="notification-severity-summary"]').textContent.startsWith("Alarms:"));
  same($$("[data-severity-count]").map((e) => e.textContent.trim()), ["1 Critical", "2 Moderate", "7 Notice"], "zero levels left out");
});

test("bell: no critical treatment at zero critical, nor for an older payload without counts", async () => {
  for (const poll of [severityPoll({ critical: 0, aiCritical: 0, alarmCritical: 0 }), FIXTURE]) {
    backend({ poll });
    await openBell();
    assert.equal($('[data-testid="notification-bell"]').getAttribute("data-critical"), "false");
    assert.ok($('[data-testid="notification-badge"]').className.includes("bg-brand"));
    assert.ok(!$('[data-testid="notification-badge"]').className.includes("bg-danger"));
    same($$('[data-testid="notification-tab-count"]').map((s) => s.getAttribute("data-critical")), ["false", "false"]);
    await closeBell();
  }
  assert.equal(toasts.filter((t) => /critical/i.test(t.title)).length, 0);
});

test("critical toast: once when a later successful poll has more critical; never on the first poll or for the same count", async () => {
  const seq = [severityPoll({ critical: 2 }), severityPoll({ critical: 2 }), severityPoll({ critical: 3 }), severityPoll({ critical: 3 }), severityPoll({ critical: 1 })];
  let i = 0;
  backend({ poll: () => json(200, clone(seq[Math.min(i++, seq.length - 1)])) });
  await openBell();
  const critical = () => toasts.filter((t) => /critical/i.test(t.title));
  assert.equal(critical().length, 0, "first poll: no toast even with 2 critical");
  const refresh = async () => click(row(9101).querySelector('[data-testid="notification-toggle-read"]'));
  await refresh(); // 2 → 2
  assert.equal(critical().length, 0, "same count: no toast");
  await refresh(); // 2 → 3
  assert.equal(critical().length, 1);
  assert.equal(critical()[0].title, "New critical notification");
  await refresh(); // 3 → 3
  await refresh(); // 3 → 1
  assert.equal(critical().length, 1, "no repeat, and a decrease never notifies");
  assert.ok(writes().every((w) => /^POST \/notifications\/9101\/(read|unread)$/.test(w)), "mark read / unread unchanged");
});

test("the pure increase rule; no audio; the same single poll", () => {
  const sev = ui.require("features/drive-vision/utils/severity");
  same([sev.criticalIncreased(null, 3), sev.criticalIncreased(2, 2), sev.criticalIncreased(2, 3), sev.criticalIncreased(3, 1), sev.criticalIncreased(2, null)], [false, false, true, false, false]);
  const nc = read("components/drive-vision/app-shell/notification-center.tsx");
  assert.doesNotMatch(nc, /new Audio|AudioContext/);
  assert.equal([...nc.matchAll(/usePolledQuery\(/g)].length, 1, "one 5-second poll, no second poller");
});
