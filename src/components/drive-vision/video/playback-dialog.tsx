"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Maximize, RotateCcw, VideoOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fleetService } from "@/features/drive-vision/api/fleet-service";
import { describeApiError, isApiError } from "@/features/drive-vision/api/errors";
import type { RecordingDto } from "@/features/drive-vision/api/types";
import { formatDate, formatTime } from "@/features/drive-vision/utils/format";
import { EmptyState } from "../shared/feedback";
import { gpsPlaybackUrl } from "../monitoring/gps-video";
import { playbackApiName, playbackFor } from "./video-model";

/** One Play click: the recording and a counter, so every click (and every retry) remounts and fetches a new token. */
export interface PlaybackRequest {
  rec: RecordingDto;
  attempt: number;
}

/**
 * Historical playback popup: the GPS vendor's recording player (GPSTrackTech `#/videoapi/rec`) in an iframe.
 * Each open calls GET /video/embed for a fresh vendor token (valid ~5 minutes) and the device's terminal number,
 * then builds the player URL from that and the recording segment. Nothing is cached between opens.
 */
export function PlaybackDialog({ deviceId, deviceName, request, onRetry, onClose }: { deviceId: number; deviceName: string; request: PlaybackRequest | null; onRetry: () => void; onClose: () => void }) {
  return (
    <Dialog open={request !== null} onOpenChange={(o) => !o && onClose()}>
      {/* Same sizing as the live video popup: the 16:9 player always fits the window with its header. */}
      <DialogContent showCloseButton={false} className="max-h-[94dvh] w-[min(96vw,1180px,calc((94dvh-88px)*16/9))] gap-3 overflow-hidden p-3 sm:max-w-none sm:p-4">
        {request ? <Player key={`${deviceId}:${request.rec.id ?? request.rec.beginTime}:${request.attempt}`} deviceId={deviceId} deviceName={deviceName} rec={request.rec} onRetry={onRetry} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

type PlayerState = { kind: "loading" } | { kind: "error"; title: string; message: string } | { kind: "ready"; url: string; terminalNo: string };

function embedErrorMessage(err: unknown): { title: string; message: string } {
  if (isApiError(err) && err.kind === "http") {
    if (err.status === 401) return { title: "Session expired", message: "Your session is no longer valid. Sign in again to play recordings." };
    if (err.status === 403) return { title: "Not allowed", message: "Your role doesn't include video playback for this device." };
    if (err.status === 404) return { title: "Device not found", message: "The server doesn't know this device any more." };
    if (err.status >= 502) return { title: "Video platform unavailable", message: "The server couldn't get a player token from the video platform. Try again in a moment." };
  }
  return { title: "Couldn't start playback", message: describeApiError(err) };
}

function randomId(): string {
  const c = globalThis.crypto;
  return typeof c?.randomUUID === "function" ? c.randomUUID() : Math.random().toString(36).slice(2, 12);
}

function Player({ deviceId, deviceName, rec, onRetry, onClose }: { deviceId: number; deviceName: string; rec: RecordingDto; onRetry: () => void; onClose: () => void }) {
  const [state, setState] = useState<PlayerState>({ kind: "loading" });
  const [frameLoaded, setFrameLoaded] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const segment = playbackFor(rec);

  useEffect(() => {
    if (!segment) return;
    const ctrl = new AbortController();
    (async () => {
      try {
        const embed = await fleetService.videoEmbed(deviceId, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const token = embed.token?.token?.trim() ?? "";
        const terminalNo = embed.terminalNo?.trim() ?? "";
        if (!terminalNo) return setState({ kind: "error", title: "No terminal number", message: "The server didn't return this device's terminal number, so its recordings can't be opened." });
        if (!token) return setState({ kind: "error", title: "No player token", message: "The server didn't return a video player token. Try again in a moment." });
        const now = Date.now();
        setState({ kind: "ready", terminalNo, url: gpsPlaybackUrl({ ...segment, terminalNo, token, apiName: playbackApiName(deviceId, now, randomId()), now }) });
      } catch (err) {
        if (ctrl.signal.aborted || (isApiError(err) && err.kind === "aborted")) return;
        setState({ kind: "error", ...embedErrorMessage(err) });
      }
    })();
    return () => ctrl.abort();
    // Fetched once per mount: the parent remounts this (new key) for every Play click and retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = `${rec.beginTime ? formatTime(rec.beginTime) : "—"} – ${rec.endTime ? formatTime(rec.endTime) : "—"}`;
  const title = `${deviceName} · Channel ${rec.channel ?? "—"}`;

  function fullscreen() {
    frameRef.current?.requestFullscreen?.().catch(() => undefined);
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-[17px] font-semibold text-ink">Playback · {title}</DialogTitle>
          <DialogDescription className="text-xs text-ink-muted tabular">
            {rec.beginTime ? formatDate(rec.beginTime) : ""} {label} (IST){state.kind === "ready" ? <span className="font-mono"> · {state.terminalNo}</span> : null}
          </DialogDescription>
        </div>
        {state.kind === "ready" ? (
          <>
            <Button variant="outline" size="sm" onClick={onRetry} title="Get a new player token and reload the recording">
              <RotateCcw /> Reload
            </Button>
            <Button variant="outline" size="sm" onClick={fullscreen} aria-label="Play full screen">
              <Maximize /> Full screen
            </Button>
          </>
        ) : null}
        <Button variant="outline" size="sm" onClick={onClose} aria-label="Close playback">
          <X /> Close
        </Button>
      </div>
      {!segment ? (
        <EmptyState icon={VideoOff} title="Can't play this recording" description="The recording has no valid channel or start and end times." className="py-12" />
      ) : state.kind === "loading" ? (
        <div className="flex aspect-video w-full items-center justify-center gap-2 rounded-xl bg-ink text-sm text-white/80" role="status">
          <Loader2 className="size-5 animate-spin" aria-hidden /> Getting a player token…
        </div>
      ) : state.kind === "error" ? (
        <div className="py-6">
          <EmptyState icon={VideoOff} title={state.title} description={state.message} className="py-6" />
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCcw /> Try again
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-ink">
            {!frameLoaded ? (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/80" role="status">
                <Loader2 className="size-5 animate-spin" aria-hidden /> Loading player…
              </div>
            ) : null}
            <iframe
              ref={frameRef}
              title={`Recording playback for ${title}`}
              src={state.url}
              className="relative size-full border-0"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer"
              onLoad={() => setFrameLoaded(true)}
            />
          </div>
          <p className="text-xs text-ink-muted">
            The recording streams live from the vehicle&apos;s storage through the video platform, so the vehicle must be online. If the player stays black at 0 KB/s, the vehicle may be offline or asleep, or the file may no longer be on the device. The player shows its own messages; this page can&apos;t see inside it. Use Reload to try again with a new token.
          </p>
          {segment ? (
            <details className="text-xs text-ink-muted">
              <summary className="cursor-pointer select-none">Playback details</summary>
              {/* What the vendor player was asked for (no token), to compare with the device's file list. */}
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono">
                <dt>device</dt>
                <dd>{state.terminalNo}</dd>
                <dt>channel</dt>
                <dd>{segment.channel}</dd>
                <dt>begintime</dt>
                <dd>{segment.begintime} (IST)</dd>
                <dt>endtime</dt>
                <dd>{segment.endtime} (IST)</dd>
                <dt>datatype / codetype</dt>
                <dd>
                  {segment.datatype} / {segment.codetype}
                </dd>
                <dt>videoFormat</dt>
                <dd>
                  {segment.videoFormat}
                  {segment.videoFormat === 98 ? " (H264)" : segment.videoFormat === 99 ? " (H265)" : ""}
                  {rec.videoFormat == null ? " — not in the recording, default used" : ""}
                </dd>
              </dl>
            </details>
          ) : null}
        </>
      )}
    </>
  );
}
