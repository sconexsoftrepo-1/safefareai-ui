// Backend V29 (live 2026-12-17): menu_key vehicles_assets → devices_assets, routePath /vehicles → /devices, menu id 7.
// The frontend reads menu keys from the server; the fleet screen is matched by routePath. MOCKED / SYNTHETIC identities.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");
const { IDENTITIES } = require("./helpers/identities.cjs");

const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));
const SRC = path.join(__dirname, "..", "src");
const pure = createRealm({ process: { env: {} } });
const p = pure.require("features/drive-vision/access/access-policy");
const idm = pure.require("features/drive-vision/access/identity");
const access = (raw) => p.computeAccess(idm.readIdentity(raw), undefined, {});

const op = (permissionCode, allowed = true) => ({ operation: permissionCode.split(".")[1].toUpperCase(), permissionCode, allowed });
/** GET /me/permissions (and the login response's identity) as the V29 backend returns it. */
const v29 = (operations, extra = {}) => ({
  userId: 31,
  platform: false,
  homeTenantId: 10,
  tenantId: 10,
  roleId: 5,
  roleCode: "TEST_FLEET_ADMIN",
  permissions: ["device.read", "device.create", "device.update", "device.delete", "group.read", "group.create", "maintenance.read", "renewal.manage", "vehicle.read"],
  screens: [
    { menuKey: "devices_assets", title: "Devices & Assets", routePath: "/devices", icon: "truck", readOnly: false, operations },
    { menuKey: "vehicles", title: "Vehicles", routePath: "/vehicle-registry", icon: "bus", readOnly: false, operations: [op("vehicle.read")] },
  ],
  ...extra,
});

test("V29 login: devices_assets at /devices renders Devices & Assets; nothing is left unmapped", () => {
  const a = access(v29([op("device.read"), op("device.create"), op("device.update"), op("device.delete")]));
  assert.ok(a.screens.has("vehicles"));
  same(a.unmappedServerPaths, []);
  same(a.serverScreens.map((s) => [s.screen, s.href, s.title]), [["vehicles", "/drive-vision/devices", "Devices & Assets"], ["vehicleRegistry", "/drive-vision/vehicle-registry", "Vehicles"]]);
  assert.equal(p.activeNavHref(["/drive-vision/devices", "/drive-vision/devices/commands", "/drive-vision/vehicle-registry"], "/drive-vision/devices/detail/"), "/drive-vision/devices");
  assert.equal(p.activeNavHref(["/drive-vision/devices", "/drive-vision/devices/commands"], "/drive-vision/devices/commands"), "/drive-vision/devices/commands");
});

test("V29: the server's per-screen operations now apply to Devices & Assets (matched by routePath /devices)", () => {
  const a = access(v29([op("device.read"), op("device.create"), op("device.update", false), op("device.delete")]));
  assert.equal(p.canPerform(a, "devices.create"), true);
  assert.equal(p.canPerform(a, "devices.update"), false, "denied on the devices_assets screen → not offered");
});

test("Devices & Assets and the Vehicles registry stay independent screens with their own permissions", () => {
  same(p.SCREENS.vehicles.requires.anyOf, ["device.read"]);
  same(p.SCREENS.vehicleRegistry.requires.anyOf, ["vehicle.read"]);
  const registryOnly = access(v29([], { permissions: ["vehicle.read"] }));
  assert.equal(registryOnly.screens.has("vehicles"), false, "no device.read → no Devices & Assets");
  assert.equal(registryOnly.screens.has("vehicleRegistry"), true, "vehicle.read → Vehicles registry");
  same(p.decideRoute("authenticated", registryOnly, "/drive-vision/devices").kind, "forbidden");
  same(p.decideRoute("authenticated", registryOnly, "/drive-vision/vehicle-registry"), { kind: "allow", screen: "vehicleRegistry" });
  assert.equal(p.SCREEN_ROUTES.vehicleRegistry, "/drive-vision/vehicle-registry");
});

test("no active source still uses the old menu key or the old app route", () => {
  const hits = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(ts|tsx)$/.test(e.name)) {
        const src = fs.readFileSync(f, "utf8");
        if (/"vehicles_assets"|'vehicles_assets'/.test(src)) hits.push(`${path.relative(SRC, f)}: menu key`);
        if (/["'`]\/drive-vision\/vehicles(?![-\w])/.test(src)) hits.push(`${path.relative(SRC, f)}: route`);
      }
    }
  })(SRC);
  same(hits, []);
  // The API paths are untouched: devices on /devices, the registry on /vehicles.
  assert.match(fs.readFileSync(path.join(SRC, "features/drive-vision/api/vehicle-registry-service.ts"), "utf8"), /api\.get<VehicleRow\[\]>\("\/vehicles"/);
});

test("tenant users and the Safe-Fare Admin get the same /devices entry; drivers never do", () => {
  for (const raw of [IDENTITIES.tenantAdmin, IDENTITIES.platformAdmin, IDENTITIES.fleetOwner]) assert.equal(p.canAccessPath(access(raw), "/drive-vision/devices"), true);
  assert.equal(p.canAccessPath(access(IDENTITIES.driver), "/drive-vision/devices"), false);
});
