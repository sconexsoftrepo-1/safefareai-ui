"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fleetService } from "@/features/drive-vision/api/fleet-service";
import { describeApiError, isApiError } from "@/features/drive-vision/api/errors";
import type { ExportDto } from "@/features/drive-vision/api/types";
import { EXPORT_POLL_LIMIT_MS, EXPORT_POLL_MS, exportPhase } from "./video-model";

/** Why the page stopped checking one job. */
export type ExportCheckProblem = { kind: "not-found" | "error" | "timeout"; message: string };

interface Tracked {
  deviceId: number | null;
  /** Latest GET /video/exports/{id} per job, newer than the list row. */
  live: Record<number, ExportDto>;
  problems: Record<number, ExportCheckProblem>;
}

const MAX_FAILURES = 3;

/**
 * Keeps uploading clip exports up to date: every EXPORT_POLL_MS it re-reads each job that is still pending
 * (GET /video/exports/{id}) until the server reports READY or FAILED. One request at a time, never a new export.
 * Gives up on a job after MAX_FAILURES failed reads, a 404, or EXPORT_POLL_LIMIT_MS of waiting, and says so.
 * Everything is dropped when the device changes; the timer stops when the page closes.
 *
 * `rows` are the list rows on screen; `extraIds` are jobs created in this session (polled even when not on the page).
 */
export function useExportStatus(deviceId: number | null, rows: ExportDto[], extraIds: number[], onReady?: (job: ExportDto) => void) {
  const [tracked, setTracked] = useState<Tracked>({ deviceId, live: {}, problems: {} });
  // State from another device counts as empty (no reset effect needed).
  const current: Tracked = tracked.deviceId === deviceId ? tracked : { deviceId, live: {}, problems: {} };

  const merged = (job: ExportDto): ExportDto => (job.id !== undefined && current.live[job.id] ? { ...job, ...current.live[job.id] } : job);

  // Read by the timer, so it doesn't restart on every render.
  const latest = useRef({ rows, extraIds, current, onReady });
  useEffect(() => {
    latest.current = { rows, extraIds, current, onReady };
  });

  useEffect(() => {
    if (deviceId === null) return;
    const ctrl = new AbortController();
    const failures = new Map<number, number>();
    const firstSeen = new Map<number, number>();
    let running = false;

    const pendingIds = (): number[] => {
      const { rows: r, extraIds: extra, current: c } = latest.current;
      const ids = new Set<number>();
      for (const job of r) if (job.id !== undefined) ids.add(job.id);
      for (const id of extra) ids.add(id);
      return [...ids].filter((id) => {
        if (c.problems[id]) return false;
        const job = c.live[id] ?? r.find((x) => x.id === id);
        // A job created here but not read yet counts as pending.
        return job ? exportPhase(job.status) === "pending" : extra.includes(id);
      });
    };

    const update = (fn: (t: Tracked) => Tracked) => setTracked((t) => fn(t.deviceId === deviceId ? t : { deviceId, live: {}, problems: {} }));
    const giveUp = (id: number, problem: ExportCheckProblem) => update((t) => ({ ...t, problems: { ...t.problems, [id]: problem } }));

    const tick = async () => {
      if (running) return;
      running = true;
      try {
        for (const id of pendingIds()) {
          const now = Date.now();
          if (!firstSeen.has(id)) {
            // From the job's creation when the server gives it, so an old stuck job isn't polled for another 20 minutes.
            const row = latest.current.current.live[id] ?? latest.current.rows.find((x) => x.id === id);
            const created = row?.createdAt ? Date.parse(row.createdAt) : NaN;
            firstSeen.set(id, Number.isFinite(created) ? Math.min(created, now) : now);
          }
          if (now - firstSeen.get(id)! > EXPORT_POLL_LIMIT_MS) {
            giveUp(id, { kind: "timeout", message: "Still preparing after 20 minutes. The vehicle may be offline. Use Refresh to check again." });
            continue;
          }
          try {
            const job = await fleetService.getExport(id, ctrl.signal);
            if (ctrl.signal.aborted) return;
            failures.delete(id);
            const before = latest.current.current.live[id] ?? latest.current.rows.find((x) => x.id === id);
            update((t) => ({ ...t, live: { ...t.live, [id]: { ...job, id } } }));
            if (exportPhase(job.status) === "ready" && exportPhase(before?.status) !== "ready") latest.current.onReady?.({ ...job, id });
          } catch (err) {
            if (ctrl.signal.aborted || (isApiError(err) && err.kind === "aborted")) return;
            if (isApiError(err) && err.kind === "http" && err.status === 404) {
              giveUp(id, { kind: "not-found", message: "The server no longer has this export job." });
              continue;
            }
            const n = (failures.get(id) ?? 0) + 1;
            failures.set(id, n);
            if (n >= MAX_FAILURES) giveUp(id, { kind: "error", message: `Couldn't check the status: ${describeApiError(err)}` });
          }
        }
      } finally {
        running = false;
      }
    };

    const timer = setInterval(() => void tick(), EXPORT_POLL_MS);
    return () => {
      ctrl.abort();
      clearInterval(timer);
    };
  }, [deviceId]);

  /** Clears the "stopped checking" notes, so polling resumes (the page's Refresh). */
  const resume = useCallback(() => setTracked((t) => (t.deviceId === deviceId ? { ...t, problems: {} } : { deviceId, live: {}, problems: {} })), [deviceId]);

  return { merged, problems: current.problems, resume };
}
