// The public website at `/`: no session, no invented figures / customers / reviews / video, and an honest demo form.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRealm } = require("./helpers/load-ts.cjs");

const SRC = path.join(__dirname, "..", "src");
const DIR = path.join(SRC, "components", "landing");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const all = fs.readdirSync(DIR).map((f) => fs.readFileSync(path.join(DIR, f), "utf8")).join("\n");
const content = read("components/landing/landing-content.ts");
const page = read("components/landing/landing-page.tsx");
const demo = createRealm({ process: { env: {} } }).require("components/landing/demo-request-model");
const same = (got, want) => assert.equal(JSON.stringify(got), JSON.stringify(want));

test("`/` is public: no auth gate, session, API client or redirect; sign-in goes to /login", () => {
  assert.match(read("app/page.tsx"), /<LandingPage \/>/);
  assert.doesNotMatch(read("app/page.tsx") + all, /AuthGate|useAuth|bootstrapAuth|api\/client|from "@\/features|useRouter|fetch\(/);
  assert.match(content, /LOGIN_PATH = "\/login"/);
  for (const f of ["site-header.tsx", "landing-page.tsx"]) assert.match(read(`components/landing/${f}`), /<Link href=\{LOGIN_PATH\}/, f);
});

test("private routes and sign-in keep their guards", () => {
  assert.match(read("app/drive-vision/layout.tsx"), /<AuthGate>\s*<DriveVisionAppShell>/);
  assert.match(read("app/login/page.tsx"), /<LoginScreen \/>/);
  assert.match(read("components/drive-vision/auth/auth-gate.tsx"), /router\.replace\(loginHref\(loginReturnPath\(pathname, window\.location\.search\)/);
});

test("every in-page link has a section", () => {
  for (const k of ["platform", "features", "solutions", "resources", "customers", "contact"]) {
    assert.ok((content + read("components/landing/site-header.tsx")).includes("href: `#${SECTION_IDS." + k + "}`"), k);
    assert.match(page, new RegExp(`<section id=\{SECTION_IDS\.${k}\}`), k);
  }
});

test("metrics have no figures until approved ones exist", () => {
  const block = content.slice(content.indexOf("PLATFORM_METRICS"), content.indexOf("// ── Features"));
  assert.equal((block.match(/value: null/g) ?? []).length, 4);
  assert.doesNotMatch(block, /value: "|\d+\+/);
});

test("customer cards are labelled placeholders; experience cards are labelled illustrations", () => {
  for (const t of ["Bus Fleet Operators", "Cab Fleet Operators", "Staff Transportation", "Mini Bus Operators", "Technology Partners", "Customer and partner showcases coming soon"]) assert.ok(content.includes(t), t);
  const block = content.slice(content.indexOf("export const SHOWCASE:"), content.indexOf("ILLUSTRATIVE_LABEL")).replace(/\/\*\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(block, /name: "|logo: "|attribution: "|illustrative: false/);
  assert.equal((block.match(/illustrative: true/g) ?? []).length, 3);
  assert.ok(content.includes("Illustrative sample experience — not a customer testimonial"));
  assert.match(page, /x\.illustrative \? <p[^>]*>\{ILLUSTRATIVE_LABEL\}/);
  assert.doesNotMatch(all, /Vijaya|CityRide|Sree Balaji|GreenLine|MetroFleet|PRASAD|\bStar\b/);
});

test("no video is claimed or simulated, and no contact details are invented", () => {
  assert.match(content, /src: null,/);
  const tour = read("components/landing/product-tour.tsx");
  assert.match(tour, /PRODUCT_TOUR\.src \?/);
  assert.match(tour, /video isn&apos;t available yet/);
  assert.doesNotMatch(tour, /\d:\d\d/);
  assert.doesNotMatch(all, /mailto:|tel:|[\w.]+@[\w-]+\.\w{2,}/);
});

test("images are local", () => {
  assert.doesNotMatch(all, /https?:\/\//);
});

const valid = { name: "A", email: "a@example.com", company: "C", fleetType: "Bus Fleet" };

test("demo form validation", () => {
  same(demo.validateDemoRequest(valid), {});
  same(Object.keys(demo.validateDemoRequest(demo.EMPTY_DEMO_REQUEST)), ["name", "email", "company", "fleetType"]);
  same(demo.validateDemoRequest({ ...valid, name: "   " }), { name: "Name is required." });
  for (const email of ["a", "a@b", "a b@c.com", "a@b.c", "@b.com"]) assert.ok(demo.validateDemoRequest({ ...valid, email }).email, email);
  assert.ok(demo.validateDemoRequest({ ...valid, fleetType: "Truck" }).fleetType);
  assert.ok(demo.validateDemoRequest({ ...valid, company: "x".repeat(151) }).company);
  same(demo.FLEET_TYPES, ["Bus Fleet", "Cab Fleet", "Mini Bus & Van", "Mixed Fleet", "Other"]);
});

test("with no endpoint the form never reports success", () => {
  same(demo.submitDemoRequest(), { status: "not-connected" });
  assert.match(demo.DEMO_NOT_CONNECTED_MESSAGE, /not been sent or saved/);
  assert.doesNotMatch(read("components/landing/demo-form.tsx"), /thank you|submitted|success/i);
});

// ── Motion ──────────────────────────────────────────────────────────────────

const css = read("components/landing/landing-motion.css");
const count = createRealm({ process: { env: {} } }).require("components/landing/count-up-model");

test("all entrance and vehicle motion is off with reduced motion, only moves transform/opacity, and never loops", () => {
  const outside = css.replace(/\/\*[\s\S]*?\*\//g, "").split("@media (prefers-reduced-motion: no-preference) {")[0];
  assert.equal(outside.trim(), "", "nothing before the guard");
  assert.doesNotMatch(css, /infinite/);
  assert.doesNotMatch(css, /transition:[^;]*\b(width|height|top|left|margin|padding|all)\b/);
  for (const f of ["vehicle-motion.tsx", "reveal-observer.tsx", "metric-value.tsx"]) assert.match(read(`components/landing/${f}`), /prefers-reduced-motion: reduce/, f);
  const moving = all.match(/\S*hover:-?(translate|scale|rotate)\S*/g).filter((c) => !c.includes("hover:after:scale-x"));
  for (const c of moving) assert.match(c, /motion-safe:/, c);
});

test("content is visible unless the observer hides it: no block starts pending", () => {
  assert.doesNotMatch(page, /data-reveal(-group)?="(pending|in)"/);
  assert.ok((page.match(/data-reveal(-group)?=""/g) ?? []).length >= 7);
});

test("the bus turns once per entry, the cab and van only tilt, each its own way", () => {
  const v = read("components/landing/vehicle-motion.tsx");
  assert.match(v, /TURNS[^=]*= \{ bus: true \}/);
  assert.match(v, /onAnimationEnd=\{\(\) => setTurning\(false\)\}/);
  assert.match(css, /animation: site-turn 1100ms/);
  assert.match(css, /data-kind="cab"\]:hover[^}]*rotateY\(-11deg\)/);
  assert.match(css, /data-kind="van"\]:hover[^}]*rotateY\(12deg\)/);
});

test("count-up keeps the published format, and leaves placeholders alone", () => {
  for (const label of ["—", "Live status", ""]) assert.equal(count.parseCount(label), null, label);
  const at = (t, p) => count.countText(t, count.parseCount(t), p);
  for (const t of ["1,200+", "1,25,000", "98.5%", "\u20b92.5 Cr", "860"]) assert.equal(at(t, 1), t);
  assert.equal(at("1,200+", 0), "0+");
  assert.equal(at("98.5%", 0), "0.0%");
  assert.match(at("1,200+", 0.9), /^1,\d{3}\+$/);
  assert.match(at("1,25,000", 0.9), /^1,2\d,\d{3}$/);
  assert.match(page, /m\.value \? <MetricValue value=\{m\.value\} \/> : m\.capability/);
});

test("motion added no dependency", () => {
  assert.doesNotMatch(all, /from "(motion|gsap|framer-motion|three|lottie)/);
});
