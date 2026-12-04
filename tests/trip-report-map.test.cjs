// Trip report route map (Google Maps Static API) — pure geometry, URL building and image retrieval.
// MOCKED ONLY: coordinates are synthetic; image requests go to a stub fetch; the key is a placeholder string.
// Nothing here contacts Google.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRealm } = require("./helpers/load-ts.cjs");

const same = (got, want, msg) => assert.equal(JSON.stringify(got), JSON.stringify(want), msg);
const realm = createRealm({ Intl, Date, URL, TextDecoder, TextEncoder, AbortSignal, Response, Uint8Array, process: { env: {} }, location: { protocol: "https:" } });
const M = () => realm.require("components/drive-vision/reports/trip-route-map");
const KEY = "test-placeholder-not-a-key";
const t = (s) => new Date(Date.UTC(2026, 10, 16, 3, 0, s)).toISOString();
const pt = (i, extra = {}) => ({ time: t(i), lat: 17.38 + i * 0.001, lon: 78.48 + i * 0.001, ...extra });

test("MAP order: valid points sorted by time; invalid coordinates dropped; mixed/invalid times keep the server order", () => {
  const { points, invalid } = M().orderedRoutePoints([pt(3), pt(1), { time: t(2), lat: null, lon: 78 }, pt(2), { time: t(4), lat: 0, lon: 0 }, { time: t(5), lat: 91, lon: 78 }, { time: t(6), lat: Number.NaN, lon: 1 }]);
  same(points.map((p) => p.lat.toFixed(3)), ["17.381", "17.382", "17.383"]);
  assert.equal(invalid, 4);
  const mixed = M().orderedRoutePoints([pt(3), { lat: 17.5, lon: 78.5 }, pt(1)]);
  same(mixed.points.map((p) => p.lat.toFixed(3)), ["17.383", "17.500", "17.381"], "not reordered when a time is missing");
  same(M().orderedRoutePoints(null), { points: [], invalid: 0 });
});

test("MAP polyline: Google's reference example encodes exactly and round-trips", () => {
  const pts = [
    { lat: 38.5, lon: -120.2 },
    { lat: 40.7, lon: -120.95 },
    { lat: 43.252, lon: -126.453 },
  ];
  assert.equal(M().encodePolyline(pts), "_p~iF~ps|U_ulLnnqC_mqNvxq`@");
  same(M().decodePolyline(M().encodePolyline(pts)), pts);
});

test("MAP plan: start/destination from the first/last recorded points; stops and incidents only with real coordinates; numbered labels", () => {
  const report = {
    locations: { route: [pt(2), pt(0), pt(1)], stops: [{ lat: 17.381, lon: 78.481 }, { lat: null, lon: 78 }], pointCount: 10, returnedPoints: 3, pointsTruncated: true },
  };
  const plan = M().buildRouteMapPlan(report, [{ lat: 17.3805, lon: 78.4805, title: "A" }, { lat: null, lon: 1, title: "B" }, { lat: 17.3815, lon: 78.4815, title: "C" }]);
  same([plan.start.lat.toFixed(3), plan.end.lat.toFixed(3)], ["17.380", "17.382"], "chronological start / end");
  same(plan.stops.length, 1);
  same(plan.incidents.map((m) => [m.label, m.title]), [["1", "A"], ["2", "C"]]);
  same(plan.meta, { recordedPoints: 10, returnedPoints: 3, validPoints: 3, invalidPoints: 0, plottedPoints: 3, truncated: true, simplified: false });
  same(M().decodePolyline(plan.encodedPath).map((p) => p.lat.toFixed(3)), ["17.380", "17.381", "17.382"], "path is exactly the recorded points in order");
  const labels = M().buildRouteMapPlan({ locations: { route: [pt(0), pt(1)] } }, Array.from({ length: 40 }, (_, i) => ({ lat: 17 + i / 100, lon: 78, title: `${i}` }))).incidents.map((m) => m.label);
  same([labels[0], labels[8], labels[9], labels[34], labels[35]], ["1", "9", "A", "Z", null], "1–9, A–Z, then unlabeled");
});

test("MAP plan: fewer than two valid points → no map (start/end are never joined by an invented line)", () => {
  assert.equal(M().buildRouteMapPlan({ locations: { route: [] , start: { lat: 17, lon: 78 }, end: { lat: 18, lon: 79 } } }), null);
  assert.equal(M().buildRouteMapPlan({ locations: { route: [pt(0), { lat: null, lon: null }] } }), null);
  assert.equal(M().buildRouteMapPlan({}), null);
});

test("MAP URL: Roadmap by default, Satellite and Hybrid supported; S/E markers, encoded path, key last; under the 16,384 limit", () => {
  const plan = M().buildRouteMapPlan({ locations: { route: [pt(0), pt(1), pt(2)], stops: [{ lat: 17.381, lon: 78.481 }] } }, [{ lat: 17.3812, lon: 78.4812, title: "x" }]);
  const url = M().staticMapUrl(plan, { key: KEY });
  const u = new URL(url);
  same([u.origin + u.pathname, u.searchParams.get("maptype"), u.searchParams.get("size"), u.searchParams.get("scale"), u.searchParams.get("format")], ["https://maps.googleapis.com/maps/api/staticmap", "roadmap", "640x360", "2", "png"]);
  same(u.searchParams.getAll("markers"), ["size:mid|color:green|label:S|17.38000,78.48000", "size:mid|color:red|label:E|17.38200,78.48200", "size:small|color:purple|17.38100,78.48100", "size:mid|color:0xF56645|label:1|17.38120,78.48120"]);
  assert.equal(u.searchParams.get("path"), `color:0x1E5AA8ff|weight:4|enc:${plan.encodedPath}`);
  assert.ok(url.endsWith(`&key=${KEY}`));
  for (const mapType of ["satellite", "hybrid"]) assert.equal(new URL(M().staticMapUrl(plan, { key: KEY, mapType })).searchParams.get("maptype"), mapType);
  assert.ok(!url.includes("directions"), "no Directions API");
  const link = M().googleMapsAreaLink(plan);
  assert.match(link, /^https:\/\/www\.google\.com\/maps\/@\?api=1&map_action=map&center=17\.38\d+,78\.48\d+&zoom=\d+&basemap=roadmap$/);
  assert.ok(!link.includes(KEY), "area link carries no key");
});

test("MAP long route: simplified only to fit the URL limit — subset of real points, start/end kept, flagged; source data untouched", () => {
  const route = Array.from({ length: 5000 }, (_, i) => ({ time: t(i), lat: 17.3 + i * 0.0001 + Math.sin(i / 3) * 0.0004, lon: 78.4 + Math.cos(i / 5) * 0.0005 + i * 0.00007 }));
  const copy = JSON.stringify(route);
  const plan = M().buildRouteMapPlan({ locations: { route } }, Array.from({ length: 35 }, (_, i) => ({ lat: 17.3 + i * 0.01, lon: 78.4, title: "x" })));
  assert.ok(plan.simplified && plan.meta.simplified, "flagged");
  assert.ok(plan.plotted.length < 5000 && plan.plotted.length > 50);
  same([plan.plotted[0], plan.plotted[plan.plotted.length - 1]], [plan.points[0], plan.points[4999]], "start and end preserved");
  const keys = new Set(plan.points.map((p) => `${p.lat},${p.lon}`));
  assert.ok(plan.plotted.every((p) => keys.has(`${p.lat},${p.lon}`)), "no invented points");
  assert.equal(plan.incidents.length, 35, "incident markers kept");
  const url = M().staticMapUrl(plan, { key: KEY, mapType: "hybrid" });
  assert.ok(url.length <= M().STATIC_MAPS_MAX_URL, `${url.length}`);
  assert.equal(JSON.stringify(route), copy, "API data unchanged");
  const short = M().buildRouteMapPlan({ locations: { route: route.slice(0, 200) } });
  assert.equal(short.simplified, false, "short routes are drawn in full");
});

test("MAP image: PNG bytes returned; CORS/network, HTTP errors, non-images and timeouts are distinct failures", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(1)]);
  const seen = [];
  const bytes = await M().fetchStaticMapImage("https://maps.googleapis.com/x", async (url, init) => (seen.push(init), new Response(png, { headers: { "content-type": "image/png" } })));
  assert.equal(bytes.length, png.length);
  same([seen[0].mode, seen[0].credentials], ["cors", "omit"]);
  const reason = (impl) => M().fetchStaticMapImage("https://x", impl, 50).then(() => "ok", (e) => [e.name, e.reason, e.status ?? null]);
  same(await reason(async () => { throw new TypeError("Failed to fetch"); }), ["MapImageError", "cors", null]);
  same(await reason(async () => new Response("no", { status: 403 })), ["MapImageError", "http", 403]);
  same(await reason(async () => new Response("<html>", { headers: { "content-type": "text/html" } })), ["MapImageError", "not-image", null]);
  same(await reason(async () => new Response("abc", { headers: { "content-type": "image/png" } })), ["MapImageError", "not-image", null], "content-type alone isn't trusted");
  // AbortSignal.timeout's timer doesn't hold Node's event loop open; keep it alive while waiting.
  const keepAlive = setInterval(() => {}, 20);
  try {
    same(await reason((url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)))), ["MapImageError", "timeout", null]);
  } finally {
    clearInterval(keepAlive);
  }
  const text = M().mapFailureText(new (M().MapImageError)("http", "x", 403));
  assert.match(text, /Maps Static API is enabled/);
  assert.ok(!text.includes("http"), "no URL or key in the message");
});

test("MAP config: Static Maps needs the same ENABLED switch; a dedicated key wins, else the JS key; never without a key", () => {
  const cfg = realm.require("components/drive-vision/map/google-maps-config");
  const r = (env) => cfg.resolveGoogleStaticMapsConfig(env);
  same(r({ NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY: "s" }), { enabled: false, reason: "disabled" });
  same(r({ NEXT_PUBLIC_GOOGLE_MAPS_ENABLED: "true" }), { enabled: false, reason: "missing-key" });
  same(r({ NEXT_PUBLIC_GOOGLE_MAPS_ENABLED: "true", NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "js", NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY: "s" }), { enabled: true, apiKey: "s" });
  same(r({ NEXT_PUBLIC_GOOGLE_MAPS_ENABLED: "true", NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "js", NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY: " " }), { enabled: true, apiKey: "js" });
  const sec = realm.require("config/security-headers");
  assert.ok(sec.googleMapsEnabled({ NEXT_PUBLIC_GOOGLE_MAPS_ENABLED: "true", NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY: "s" }), "CSP allows Google when only the static key is set");
});
