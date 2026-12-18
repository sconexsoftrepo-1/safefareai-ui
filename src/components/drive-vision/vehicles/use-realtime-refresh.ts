"use client";

import { useEffect, useRef } from "react";
import { REALTIME_POLL_MS } from "../monitoring/live-fleet-model";

/**
 * Re-reads one device's GET /monitor/realtime on Live Monitoring's interval (REALTIME_POLL_MS), only while the tab
 * is visible and the previous request has finished — the same rules Live Monitoring uses. Only the realtime read is
 * refreshed here; nothing else on the page is put on a timer.
 */
export function useRealtimeRefresh(query: { loading: boolean; refreshing: boolean; refetch: () => void }, enabled: boolean) {
  const busy = useRef(false);
  useEffect(() => {
    busy.current = query.loading || query.refreshing;
  }, [query.loading, query.refreshing]);
  const { refetch } = query;
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !busy.current) refetch();
    }, REALTIME_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, refetch]);
}
