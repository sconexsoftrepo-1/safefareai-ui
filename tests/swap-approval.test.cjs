// Dispatch → Swap requests: approve / reject rules (backend swap-approval contract). No network.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");

const realm = createRealm({ process: { env: {} }, URL });
const m = realm.require("components/drive-vision/operations/swap-approval-model");
const { ApiError } = realm.require("features/drive-vision/api/errors");
const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", "src", rel), "utf8");
const http = (status, message, errorCode) => new ApiError({ kind: "http", status, message, errorCode, method: "POST", path: "/swap-requests/87/approve" });

const SWAP = { id: 87, dispatchId: 1162, fromDriverId: 213, fromDriverName: "Satish (Test Driver)", toDriverId: null, toDriverName: null, status: "PENDING", scheduledEnd: "2026-12-30T18:00:00+05:30" };
const DRIVERS = [
  { id: 213, name: "Satish (Test Driver)", licence: { status: "VALID" } },
  { id: 214, name: "Ravi", licence: { status: "VALID" } },
  { id: 215, name: "Anil", licence: { status: "EXPIRED", expiresOn: "2026-01-01" } },
  { id: 216, name: "Kiran", licence: { status: "EXPIRING", expiresOn: "2026-12-28" } },
  { id: 217, name: "Mohan", licence: { status: "EXPIRING", expiresOn: "2027-01-15" } },
  { id: 218, name: "Suresh", licence: { status: "MISSING" } },
];

test("[1] Approve / Reject only for PENDING", () => {
  assert.equal(m.canDecideSwap({ status: "PENDING" }), true);
  assert.equal(m.canDecideSwap({ status: "pending" }), true);
  for (const status of ["APPROVED", "REJECTED", "CANCELLED", undefined]) assert.equal(m.canDecideSwap({ status }), false, String(status));
});

test("[5] list shows Not selected when the request names no replacement", () => {
  assert.equal(m.replacementLabel({ toDriverName: null, toDriverId: null }), "Not selected");
  assert.equal(m.replacementLabel({ toDriverName: "Ravi", toDriverId: 214 }), "Ravi");
});

test("[2] options: the requesting driver is left out; licence rules per status", () => {
  const opts = m.replacementOptions(DRIVERS, SWAP);
  assert.deepEqual(opts.map((o) => o.value), ["214", "215", "216", "217", "218"]);
  const by = Object.fromEntries(opts.map((o) => [o.value, o]));
  same([by["214"].disabled, by["214"].note], [false, undefined]);
  same([by["215"].disabled, by["215"].note], [true, "Licence expired"]);
  assert.equal(by["216"].disabled, false);
  assert.equal(by["216"].warn, true, "expires before the trip ends");
  assert.match(by["216"].note, /2026-12-28/);
  same([by["217"].disabled, by["217"].warn], [false, false]);
  same([by["218"].disabled, by["218"].note], [false, "No licence on file"]);
});

test("[2] selection: nothing when toDriverId is null; the named driver when selectable", () => {
  const opts = m.replacementOptions(DRIVERS, SWAP);
  assert.equal(m.initialReplacement(opts, SWAP), "");
  assert.equal(m.initialReplacement(opts, { toDriverId: 214 }), "214");
  assert.equal(m.initialReplacement(opts, { toDriverId: 215 }), "", "an expired licence isn't preselected");
  assert.equal(m.initialReplacement(opts, { toDriverId: 999 }), "", "unknown driver");
});

test("[3][4] approve body: always toDriverId; none without a driver; note trimmed and optional", () => {
  assert.equal(m.approveBody("", "x"), null);
  same(m.approveBody("214", ""), { toDriverId: 214 });
  same(m.approveBody("214", "  Approved  "), { toDriverId: 214, note: "Approved" });
  assert.equal(m.approveBody("214", "a".repeat(600)).note.length, 500);
});

test("[6] errors: server msg shown; 409 closes and reloads, except Dispatch conflicts", () => {
  for (const msg of ["The swap request is CANCELLED", "The swap request is no longer pending", "A dispatch that is IN_PROGRESS cannot be reassigned"]) {
    const a = m.decisionErrorAction(http(409, msg, "CONFLICT"));
    same([a.message, a.closeAndReload], [msg, true]);
  }
  const conflict = m.decisionErrorAction(http(409, "Dispatch conflicts: DRIVER_DOUBLE_BOOKED - Ravi has another trip at that time"));
  same([conflict.closeAndReload, conflict.message.startsWith("Dispatch conflicts")], [false, true]);
  assert.match(conflict.hint, /another driver/);
  const vehicle = m.decisionErrorAction(http(409, "Dispatch conflicts: VEHICLE_DOUBLE_BOOKED - the vehicle has another trip"));
  same([vehicle.closeAndReload, /won't help/.test(vehicle.hint)], [false, true]);
  const unknown = m.decisionErrorAction(http(400, "Unknown driver"));
  same([unknown.reloadDrivers, unknown.closeAndReload], [true, false]);
  assert.match(m.decisionErrorAction(http(400, "The replacement must be a different driver")).hint, /other than/);
  assert.match(m.decisionErrorAction(http(403, "")).message, /permission/);
});

test("[7] the approve flow never edits the trip; the dialog sends toDriverId and only PENDING rows get buttons", () => {
  const dialog = read("components/drive-vision/operations/approve-swap-dialog.tsx");
  assert.doesNotMatch(dialog, /updateDispatch|PUT/);
  assert.match(dialog, /decideSwap\(swap\.id, "approve", body\)/);
  assert.match(dialog, /confirmDisabled=\{!body/);
  const page = read("components/drive-vision/operations/dispatch-page.tsx");
  assert.match(page, /!canDecideSwap\(s\)/);
  assert.doesNotMatch(page, /decideSwap\([^)]*"approve"/, "approve goes through the dialog only");
});
