// Tenant selection UX: page-level notices reuse the top-bar TenantSwitcher (one context, no navigation).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createRealm } = require("./helpers/load-ts.cjs");
const { ALL_CODES, IDENTITIES } = require("./helpers/identities.cjs");

const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const pure = createRealm({ process: { env: {} } });
const p = pure.require("features/drive-vision/access/access-policy");
const idm = pure.require("features/drive-vision/access/identity");
const access = (raw, selectedTenantId) => p.computeAccess(idm.readIdentity(raw), undefined, { selectedTenantId });
const SFA = { userId: 1, platform: true, homeTenantId: null, tenantId: null, roleId: 1, roleCode: "ADMIN", permissions: ALL_CODES.filter((c) => c !== "driver.app"), screens: [] };

test("the notice shows on the same tenant-scoped screens with or without a selected tenant", () => {
  const all = p.tenantContextScreens(access(SFA));
  const one = p.tenantContextScreens(access(SFA, 10));
  assert.ok(all.has("video"), "Historical Video (video.export) needs a tenant");
  assert.ok(all.has("drivers"));
  assert.deepEqual([...one].sort(), [...all].sort(), "a selected tenant swaps the banner for the indicator on the same screens");
  assert.equal(p.tenantBlockedScreens(access(SFA, 10)).size, 0);
  assert.equal(p.tenantContextScreens(access(IDENTITIES.dispatcher)).size, 0, "tenant users never see it");
});

test("the notice opens the shared TenantSwitcher instead of linking to Platform → Tenants", () => {
  const notice = read("components/drive-vision/shared/tenant-required.tsx");
  assert.doesNotMatch(notice, /SCREEN_ROUTES\.tenants|next\/link|router\.(push|replace)/, "no navigation from the notice");
  assert.match(notice, /<TenantSwitcher[\s\S]*?trigger=/);
  assert.match(notice, /useTenantContext\(\)/);
  assert.doesNotMatch(notice, /selectTenant\(|setTenantSelection|platformService/, "no selection logic or API of its own");
  for (const text of ["Viewing all tenants.", "Select a tenant to view or manage tenant-specific records.", "Select tenant", "Tenant: ", "Change tenant"]) assert.ok(notice.includes(text), text);
});

test("the switcher stays the single implementation: custom trigger, same guards, record routes only are left", () => {
  const sw = read("components/drive-vision/app-shell/tenant-switcher.tsx");
  assert.match(sw, /if \(!ctx\.canSelectTenant\) return null;/);
  assert.match(sw, /trigger \? \(\s*trigger\(\{ label, isTenantSelected: ctx\.isTenantSelected, pending \}\)/);
  assert.match(sw, /data-testid="tenant-switcher"/, "the header trigger is unchanged");
  assert.match(sw, /const RECORD_ROUTES = \[`\$\{SCREEN_ROUTES\.vehicles\}\/detail`\];/);
  assert.match(sw, /if \(screen && RECORD_ROUTES\.some\(/, "screen roots and sub-screens keep their URL after a switch");
  // The topbar still renders the default switcher.
  assert.match(read("components/drive-vision/app-shell/topbar.tsx"), /<TenantSwitcher \/>/);
});
