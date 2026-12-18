/**
 * Legacy route, redirect-only (backend V29 moved Devices & Assets from /vehicles to /devices). It renders nothing:
 * once authentication and permissions have loaded, RouteGuard sends it to the same path under /drive-vision/devices,
 * keeping the query (legacyRouteRedirect). A client-side redirect, so the page can be exported as a static file.
 */
export default function LegacyVehiclesRoute() {
  return null;
}
