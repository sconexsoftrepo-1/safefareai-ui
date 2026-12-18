// Driver Management — driver login, PUT semantics, error codes, Assign Vehicle picker, licence expiries.
// Contract: docs/contracts/driver-login-api.txt. MOCKED / SYNTHETIC ONLY: requests go to a stub fetch.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");
const { MemoryStorage, createLockManager } = require("./helpers/browser-fakes.cjs");
const { IDENTITIES } = require("./helpers/identities.cjs");

const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));
const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const pure = createRealm({ process: { env: {} } });
const m = pure.require("components/drive-vision/drivers/drivers-model");
const p = pure.require("features/drive-vision/access/access-policy");
const idm = pure.require("features/drive-vision/access/identity");
const { ApiError } = pure.require("features/drive-vision/api/errors");
const access = (raw) => p.computeAccess(idm.readIdentity(raw), undefined, {});

const PW = "Kiran12345";
const form = (extra) => ({ ...m.EMPTY_DRIVER_FORM, name: "Kiran Babu", phone: "+91 91111 22203", email: "kiran@ganeshtravels.in", password: PW, confirmPassword: PW, ...extra });
const EDIT_NO_LOGIN = { mode: "edit", hasLogin: false };

// ── Password policy ─────────────────────────────────────────────────────────

test("password policy: 10–72 chars, a letter and a number, not the phone or email", () => {
  const problem = (pw, phone = "+91 91111 22203", email = "k@x.in") => m.passwordProblem(pw, phone, email);
  assert.equal(problem(PW), null);
  assert.match(problem("Kiran1234"), /at least 10/);
  assert.match(problem("K1" + "a".repeat(71)), /72 characters or fewer/);
  assert.equal(problem("K1" + "a".repeat(70)), null, "72 is allowed");
  assert.match(problem("abcdefghijk"), /letter and one number/);
  assert.match(problem("12345678901"), /letter and one number/);
  assert.match(problem("ab12345678", "ab12345678"), /phone or email/);
  assert.match(problem("Kiran1@x.in", "", "KIRAN1@X.IN"), /phone or email/, "email compared case-insensitively");
  same(m.passwordRules("", "", "").map((r) => r.met), [false, false, false]);
  same(m.passwordRules(PW, "", "").map((r) => r.id), ["length", "letterDigit", "notContact"]);
});

// ── Create ──────────────────────────────────────────────────────────────────

test("create: password and confirmation required and must match; phone or email required", () => {
  same(m.validateDriverForm(form()), {});
  assert.ok(m.validateDriverForm(form({ password: "", confirmPassword: "" })).password);
  assert.ok(m.validateDriverForm(form({ confirmPassword: "" })).confirmPassword);
  assert.ok(m.validateDriverForm(form({ confirmPassword: PW + "x" })).confirmPassword);
  const noContact = m.validateDriverForm(form({ phone: "", email: "" }));
  assert.ok(noContact.phone && noContact.email, "CONTACT_REQUIRED mirrored on both fields");
  same(m.validateDriverForm(form({ phone: "" })), {}, "email alone is enough");
  same(m.validateDriverForm(form({ email: "" })), {}, "phone alone is enough");
  assert.ok(m.validateDriverForm(form({ licenceIssuedOn: "2020-01-02", licenceExpiresOn: "2020-01-01" })).licenceExpiresOn);
});

test("create body matches the documented payload: login fields in, confirmPassword and userId out", () => {
  const f = form({
    licenceNo: "AP31 2019 0012345",
    licenceClass: "HMV",
    licenceIssuedOn: "2019-06-01",
    licenceExpiresOn: "2027-05-31",
    icCardNo: "IC-00921",
    gender: "M",
    address: "MVP Colony, Visakhapatnam",
    dateOfBirth: "1988-02-14",
    emergencyContactName: "Lakshmi",
    emergencyContactPhone: "+91 92222 33344",
    hiredOn: "2024-01-10",
    remark: "Night shifts",
  });
  const body = m.driverRequestBody(f, m.CREATE_CONTEXT);
  const want = {
    name: "Kiran Babu",
    phone: "+91 91111 22203",
    email: "kiran@ganeshtravels.in",
    password: PW,
    locale: "en",
    timezone: "Asia/Kolkata",
    licenceNo: "AP31 2019 0012345",
    licenceClass: "HMV",
    licenceIssuedOn: "2019-06-01",
    licenceExpiresOn: "2027-05-31",
    icCardNo: "IC-00921",
    gender: "M",
    address: "MVP Colony, Visakhapatnam",
    dateOfBirth: "1988-02-14",
    emergencyContactName: "Lakshmi",
    emergencyContactPhone: "+91 92222 33344",
    hiredOn: "2024-01-10",
    remark: "Night shifts",
    status: "ACTIVE",
  };
  same(Object.keys(body).sort(), Object.keys(want).sort());
  for (const k of Object.keys(want)) assert.equal(body[k], want[k], k);
  assert.equal(m.driverRequestBody(form({ password: "  spaced 12345 " })).password, "  spaced 12345 ", "passwords are never trimmed");
});

// ── Edit ────────────────────────────────────────────────────────────────────

test("edit: password empty by default and optional; sent only when typed; userId never sent", () => {
  const stored = { id: 4, userId: 77, name: "Kiran Babu", phone: "+91 91111 22203", status: "ACTIVE", licence: { number: "L1" } };
  const ctx = m.editContext(stored);
  same(ctx, { mode: "edit", hasLogin: true, storedLoginPrefs: false });
  const f = m.driverFormFrom(stored);
  same([f.password, f.confirmPassword], ["", ""]);
  same(m.validateDriverForm(f, ctx), {});
  const body = m.driverRequestBody(f, ctx);
  same(body, { name: "Kiran Babu", status: "ACTIVE", licenceNo: "L1", phone: "+91 91111 22203" });
  const changed = m.driverRequestBody({ ...f, password: PW, confirmPassword: PW }, ctx);
  assert.equal(changed.password, PW);
  assert.equal("locale" in changed, false, "an existing login's language isn't overwritten with a default");
  assert.ok(m.validateDriverForm({ ...f, password: PW }, ctx).confirmPassword, "confirmation required with a new password");
  assert.ok(m.validateDriverForm({ ...f, confirmPassword: PW }, ctx).password, "a stray confirmation is flagged");
  assert.ok(m.validateDriverForm({ ...f, phone: "" }, ctx).phone, "a driver with a login keeps a contact");
});

test("edit: locale / time zone resent when the server returns them; a driver without a login can get one", () => {
  const withPrefs = { id: 4, userId: 7, name: "A", phone: "12345", status: "ACTIVE", locale: "te", timezone: "Asia/Dubai" };
  const f = m.driverFormFrom(withPrefs);
  same(m.driverRequestBody(f, m.editContext(withPrefs)), { name: "A", status: "ACTIVE", phone: "12345", locale: "te", timezone: "Asia/Dubai" });

  const noLogin = { id: 5, userId: null, name: "B", status: "ACTIVE" };
  const g = m.driverFormFrom(noLogin);
  same(m.validateDriverForm(g, EDIT_NO_LOGIN), {}, "no login, no password: contact optional");
  same(m.driverRequestBody(g, EDIT_NO_LOGIN), { name: "B", status: "ACTIVE" });
  const creating = { ...g, password: PW, confirmPassword: PW };
  assert.ok(m.validateDriverForm(creating, EDIT_NO_LOGIN).phone, "creating a login needs a phone or email");
  same(m.driverRequestBody({ ...creating, email: "b@x.in" }, EDIT_NO_LOGIN), { name: "B", status: "ACTIVE", email: "b@x.in", password: PW, locale: "en", timezone: "Asia/Kolkata" });
});

test("edit: deactivating an active driver is detected for the sign-out warning", () => {
  assert.equal(m.deactivates({ status: "ACTIVE" }, { ...form(), status: "INACTIVE" }), true);
  assert.equal(m.deactivates({ status: "INACTIVE" }, { ...form(), status: "INACTIVE" }), false);
  assert.equal(m.deactivates({ status: "ACTIVE" }, { ...form(), status: "ACTIVE" }), false);
  assert.equal(m.hasLogin({ userId: null }), false);
  assert.equal(m.hasLogin({}), false);
  assert.equal(m.hasLogin({ userId: 0 }), true);
  assert.equal(m.canBeAssigned({ status: "INACTIVE" }), false);
  assert.equal(m.canBeAssigned({ status: "ACTIVE" }), true);
});

// ── Errors ──────────────────────────────────────────────────────────────────

const http = (status, errorCode, message, fieldErrors) => new ApiError({ kind: "http", status, errorCode, message, fieldErrors, method: "POST", path: "/drivers" });
const generic = () => "generic";

test("errors: codes map to fields; fieldErrors map by name; the server msg is shown", () => {
  same(m.driverFieldErrors(http(409, "PHONE_TAKEN", "Phone is already in use")), { phone: "Phone is already in use" });
  same(m.driverFieldErrors(http(409, "EMAIL_TAKEN", "")), { email: "Email is already in use." });
  same(Object.keys(m.driverFieldErrors(http(400, "CONTACT_REQUIRED", "x"))).sort(), ["email", "phone"]);
  same(m.driverFieldErrors(http(400, "PASSWORD_POLICY", "Too weak")), { password: "Too weak" });
  same(m.driverFieldErrors(http(409, "IC_CARD_TAKEN", "")), { icCardNo: "IC card number is already used." });
  same(
    m.driverFieldErrors(http(400, "VALIDATION_FAILED", "Validation failed", [{ field: "phone", message: "Phone is already in use" }, { field: "licence.number", message: "Too long" }, { field: "unknown", message: "?" }])),
    { phone: "Phone is already in use", licenceNo: "Too long" }
  );
  assert.equal(m.driverErrorMessage(http(400, "VALIDATION_FAILED", "Validation failed"), generic), "Validation failed");
  assert.equal(m.driverErrorMessage(http(409, "RESOURCE_IN_USE", "Driver in use"), generic), "This driver has open dispatches. Reassign or cancel the dispatches before deleting the driver.");
  assert.equal(m.driverErrorMessage(http(404, "NOT_FOUND", ""), generic), "Driver not found. It may have been deleted.");
  assert.equal(m.driverErrorMessage(http(403, undefined, ""), generic), "You don't have permission to do that.");
  assert.equal(m.driverErrorMessage(http(409, "OPERATION_NOT_ALLOWED", ""), generic), m.DRIVER_ERROR_CODES.OPERATION_NOT_ALLOWED.message);
  assert.equal(m.driverErrorMessage(new Error("x"), generic), "generic");
});

// ── Vehicle picker & licence expiries ───────────────────────────────────────

test("vehicle picker: GET /vehicles/available rows → device id from device.id or deviceId; none = unassignable", () => {
  const rows = [
    { id: 1, vehicleNumber: "AP31Z0044", make: "Tata", model: "Starbus", vehicleType: "BUS", device: { id: 18, name: "Bus 18" } },
    { id: 2, vehicleNumber: "AP31Z0045", deviceId: 19, device: null },
    { id: 3, vehicleNumber: "AP31Z0046", device: null },
  ];
  const c = m.vehicleChoicesFrom(rows);
  same(c.map((x) => [x.key, x.vehicleId, x.deviceId, x.label]), [["v1", 1, 18, "AP31Z0044"], ["v2", 2, 19, "AP31Z0045"], ["v3", 3, null, "AP31Z0046"]]);
  assert.match(c[0].detail, /BUS · Tata Starbus · Device: Bus 18/);
  assert.match(c[2].detail, /No device fitted/);
});

test("licence expiries: upcoming / expired filters, soonest first, days text", () => {
  const rows = [
    { id: 1, licence: { status: "EXPIRING", daysToExpiry: 20 } },
    { id: 2, licence: { status: "EXPIRED", daysToExpiry: -3 } },
    { id: 3, licence: { status: "EXPIRING", daysToExpiry: 2 } },
    { id: 4, licence: { status: "EXPIRED" } },
  ];
  same(m.filterExpiries(rows, "all").map((d) => d.id), [2, 3, 1, 4]);
  same(m.filterExpiries(rows, "upcoming").map((d) => d.id), [3, 1]);
  same(m.filterExpiries(rows, "expired").map((d) => d.id), [2, 4]);
  same([m.daysRemainingText(0), m.daysRemainingText(1), m.daysRemainingText(12), m.daysRemainingText(-1), m.daysRemainingText(-4), m.daysRemainingText(undefined)], ["Today", "1 day", "12 days", "1 day overdue", "4 days overdue", "—"]);
});

// ── Permissions & page wiring ───────────────────────────────────────────────

test("permissions: the vehicle picker needs vehicle.read; actions follow driver.create / update / delete", () => {
  assert.equal(p.canViewWidget(access({ ...IDENTITIES.dispatcher, permissions: ["driver.read", "driver.update"] }), "drivers.vehicleChoices"), false);
  assert.equal(p.canViewWidget(access({ ...IDENTITIES.dispatcher, permissions: ["driver.read", "driver.update", "vehicle.read"] }), "drivers.vehicleChoices"), true);
  same(p.WIDGETS["drivers.vehicleChoices"].operations, ["GET /api/v1/vehicles/available"]);
  const page = read("components/drive-vision/drivers/drivers-page.tsx");
  assert.match(page, /useActionGate\("drivers\.create"\)/);
  assert.match(page, /useCan\("drivers\.update"\)/);
  assert.match(page, /useCan\("drivers\.delete"\)/);
  assert.match(page, /vehicleRegistryService\.listAllAvailableVehicles\(\)/);
  assert.doesNotMatch(page, /fleetService\.listAllDevices/, "the picker no longer lists every device");
  assert.doesNotMatch(page, /df-userId|Linked user id/, "no Linked User ID input");
  assert.match(page, /The driver will be signed out of the app and cannot sign in until the account is activated again\./);
});

// ── Service (stub fetch) ────────────────────────────────────────────────────

function openRealm(respond) {
  const storage = new MemoryStorage();
  storage.setItem("safefare:session:v1", JSON.stringify({ accessToken: "a.b.c", tokenType: "Bearer", accessExpiresAt: Date.now() + 600_000, refreshToken: "r", refreshExpiresAt: null }));
  const calls = [];
  async function fetch(url, init = {}) {
    const u = new URL(url);
    calls.push({ method: init.method ?? "GET", path: u.pathname.replace("/api/v1", ""), query: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = respond(u.pathname.replace("/api/v1", ""), init.method ?? "GET", u);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }
  const sink = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, () => {}]));
  const realm = createRealm({ console: sink, sessionStorage: storage, navigator: { locks: createLockManager() }, fetch, AbortSignal, performance, crypto: globalThis.crypto, atob, structuredClone, URL, process: { env: { NODE_ENV: "test", NEXT_PUBLIC_API_BASE_URL: "http://api.test" } } }, { react: { useSyncExternalStore: () => undefined } });
  const r = (x) => realm.require(x);
  return { calls, ops: r("features/drive-vision/api/operations-service").operationsService, vehicles: r("features/drive-vision/api/vehicle-registry-service").vehicleRegistryService, model: r("components/drive-vision/drivers/drivers-model") };
}
const ok = (data, total) => [200, { code: 200, msg: "Success", data, total }];

test("service: create sends one POST /drivers with the login fields and returns id + userId; no user call", async () => {
  const s = openRealm(() => ok({ id: 31, userId: 905, name: "Kiran Babu" }));
  const saved = await s.ops.createDriver(s.model.driverRequestBody(form()));
  same([saved.id, saved.userId], [31, 905]);
  same(s.calls.map((c) => `${c.method} ${c.path}`), ["POST /drivers"]);
  assert.equal(s.calls[0].body.password, PW);
  assert.equal("confirmPassword" in s.calls[0].body, false);
});

test("service: DELETE refused with RESOURCE_IN_USE shows the dispatch message", async () => {
  const s = openRealm(() => [409, { code: 409, msg: "Driver has open dispatches", data: null, extend: { errorCode: "RESOURCE_IN_USE" } }]);
  await assert.rejects(s.ops.deleteDriver(4), (err) => err.status === 409 && s.model.driverErrorMessage(err, generic) === s.model.RESOURCE_IN_USE_MESSAGE);
});

test("service: available vehicles are read page by page from GET /vehicles/available", async () => {
  const s = openRealm((pth, meth, u) => ok(u.searchParams.get("pageNumber") === "1" ? [{ id: 1, device: { id: 18 } }] : [{ id: 2, device: { id: 19 } }], 2));
  const res = await s.vehicles.listAllAvailableVehicles();
  same(res.items.map((v) => v.id), [1, 2]);
  same(s.calls.map((c) => `${c.method} ${c.path} ${c.query.pageNumber}/${c.query.pageSize}`), ["GET /vehicles/available 1/100", "GET /vehicles/available 2/100"]);
});
