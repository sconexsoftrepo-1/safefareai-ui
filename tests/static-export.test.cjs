// Static export (GoDaddy shared hosting): no server redirects, and the redirect-only routes resolve on
// the client through the existing RouteGuard landing logic, after authentication and permissions load.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRealm } = require("./helpers/load-ts.cjs");

const realm = createRealm({ process: { env: {} } });
const p = realm.require("features/drive-vision/access/access-policy");
const { readIdentity } = realm.require("features/drive-vision/access/identity");
const { IDENTITIES } = require("./helpers/identities.cjs");
const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const admin = p.computeAccess(readIdentity(IDENTITIES.tenantAdmin));
const platform = p.computeAccess(readIdentity(IDENTITIES.platformAdmin));
const unmapped = p.computeAccess(readIdentity({ userId: 2, platform: false, roleCode: "UNMAPPED", permissions: [] }));
const DEVICES = "/drive-vision/devices";
const COMMANDS = "/drive-vision/devices/commands";
const LEGACY = "/drive-vision/vehicles";

test("backend V29: /drive-vision/devices is the Devices & Assets screen; Device commands keeps its own route; no loops", () => {
  for (const a of [admin, platform, unmapped]) {
    assert.equal(p.landingRedirect(a, DEVICES), null, "a real screen: never rewritten");
    assert.equal(p.landingRedirect(a, COMMANDS), null);
  }
  same(p.decideRoute("authenticated", admin, DEVICES), { kind: "allow", screen: "vehicles" });
  same(p.decideRoute("authenticated", admin, COMMANDS).screen, "commands");
  same(p.decideRoute("unknown", admin, DEVICES), { kind: "checking" });
  same(p.decideRoute("unauthenticated", admin, DEVICES), { kind: "login", next: DEVICES });
  // Device commands keeps its own grant: no grant → the access-denied panel, as before.
  assert.equal(p.decideRoute("authenticated", unmapped, COMMANDS).kind, "forbidden");
  // Without device.read, Devices & Assets is denied (not redirected).
  same(p.decideRoute("authenticated", unmapped, DEVICES).kind, "forbidden");
});

test("legacy /drive-vision/vehicles[/…] redirects to /drive-vision/devices[/…] for every user, once permissions load", () => {
  for (const a of [admin, platform, unmapped]) {
    assert.equal(p.landingRedirect(a, LEGACY), DEVICES);
    assert.equal(p.landingRedirect(a, `${LEGACY}/`), `${DEVICES}/`);
    assert.equal(p.landingRedirect(a, `${LEGACY}/detail/`), `${DEVICES}/detail/`);
    assert.equal(p.landingRedirect(a, `${LEGACY}/new`), `${DEVICES}/new`);
    assert.equal(p.landingRedirect(a, p.landingRedirect(a, LEGACY)), null, "the target never redirects again (no loop)");
  }
  same(p.decideRoute("authenticated", admin, LEGACY), { kind: "forbidden", screen: null, reason: "unknown-route" });
  assert.equal(p.landingRedirect(admin, "/drive-vision/vehicle-registry"), null, "the Vehicles registry is never touched");
  assert.equal(p.legacyRouteRedirect("/drive-vision/vehiclesx"), null, "whole segments only");
  for (const f of ["vehicles/page.tsx", "vehicles/detail/page.tsx", "vehicles/new/page.tsx"]) assert.match(read(`src/app/drive-vision/${f}`), /return null;/, f);
});

test("the role-based /drive-vision landing is unchanged", () => {
  assert.equal(p.landingRedirect(platform, "/drive-vision"), p.SCREEN_ROUTES.platform);
  assert.equal(p.landingRedirect(admin, "/drive-vision/"), p.defaultLanding(admin));
});

test("no server redirect() remains under src/app; the redirect-only pages render nothing or a client redirect", () => {
  const offenders = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(ts|tsx)$/.test(e.name) && /\b(permanentRedirect|redirect)\(/.test(fs.readFileSync(f, "utf8"))) offenders.push(path.relative(ROOT, f));
    }
  })(path.join(ROOT, "src", "app"));
  same(offenders, []);
  assert.match(read("src/app/drive-vision/vehicles/page.tsx"), /return null;/);
  assert.match(read("src/app/drive-vision/devices/page.tsx"), /<VehiclesPage \/>/, "/devices renders the existing Devices & Assets screen");
  // `/` is the public website: no redirect and no session there.
  assert.match(read("src/app/page.tsx"), /<LandingPage \/>/);
});

test("next.config: static export with trailing slashes and unoptimised images; no server-only routing config", () => {
  const cfg = read("next.config.ts");
  assert.match(cfg, /^\s*output: "export",/m);
  assert.match(cfg, /^\s*trailingSlash: true,/m);
  assert.match(cfg, /unoptimized: true/);
  assert.match(cfg, /reactStrictMode: true/);
  assert.match(cfg, /poweredByHeader: false/);
  assert.match(cfg, /devIndicators: false/);
  assert.doesNotMatch(cfg, /\b(redirects|rewrites|headers)\s*[:(]/);
});
