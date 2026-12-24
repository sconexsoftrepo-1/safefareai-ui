"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Clapperboard, Download, ExternalLink, Film, Loader2, Play, PlayCircle, RefreshCw, RotateCcw, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fleetService } from "@/features/drive-vision/api/fleet-service";
import { describeApiError, isApiError } from "@/features/drive-vision/api/errors";
import type { ExportDto, ExportRequest, RecordingDto } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { useCan } from "@/features/drive-vision/access/use-access";
import { formatDate, formatDateTime, formatTime } from "@/features/drive-vision/utils/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "../shared/page-header";
import { Panel, PanelHeader } from "../shared/panel";
import { FilterBar, FilterSelect } from "../shared/filter-bar";
import { EmptyState, LoadingSkeleton } from "../shared/feedback";
import { ApiErrorState } from "../shared/api-states";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { StatusBadge, type Tone } from "../shared/status-badge";
import { toast } from "../shared/toast-provider";
import { safeHttpUrl } from "../reports/reports-model";
import { RecordingCalendar } from "./recording-calendar";
import { PlaybackDialog, type PlaybackRequest } from "./playback-dialog";
import { ClipDownload } from "./clip-download";
import { useExportStatus } from "./use-export-status";
import { calendarDayKeys, channelOptions, clipFileBase, exportPhase, exportRequestFor, exportStatusLabel, istDayKey, istDayRange, playbackFor, sameSegment } from "./video-model";

const EXPORT_PAGE_SIZE = 10;

const PHASE_TONE: Record<ReturnType<typeof exportPhase>, Tone> = { pending: "info", ready: "success", failed: "danger", other: "neutral" };

/**
 * Historical Video on live BFF data: recording calendar (GET /devices/{id}/recording-calendar),
 * the day's recordings (GET /devices/{id}/recordings) and clip exports (GET/POST /video/exports; jobs still
 * uploading are re-read with GET /video/exports/{id} until READY, when the MP4 can be downloaded).
 * Play on a recording opens the vendor's recording player (playback-dialog.tsx), which asks
 * GET /video/embed for a fresh player token on every click.
 */
export function VideoWorkspace() {
  const params = useSearchParams();
  const linked = /^\d+$/.test(params.get("device") ?? "") ? Number(params.get("device")) : null;
  const [now] = useState(() => new Date());
  const today = istDayKey(now);
  const [deviceId, setDeviceId] = useState<number | null>(linked);
  const [channel, setChannel] = useState("all");
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [exportPage, setExportPage] = useState(1);
  const [pendingExport, setPendingExport] = useState<ExportRequest | null>(null);
  const [playback, setPlayback] = useState<PlaybackRequest | null>(null);
  /** Jobs created on this page (per device), polled even before the list shows them. */
  const [created, setCreated] = useState<{ deviceId: number | null; ids: number[] }>({ deviceId: null, ids: [] });
  const canExport = useCan("video.export");

  const devicesQ = useApiQuery("video:devices", () => fleetService.listAllDevices());
  const devices = useMemo(() => (devicesQ.data?.items ?? []).filter((d) => d.id !== undefined), [devicesQ.data]);
  const device = devices.find((d) => d.id === deviceId);
  const channels = channelOptions(device);

  const calendarQ = useApiQuery(deviceId !== null ? `video:calendar:${deviceId}:${month}` : null, () => fleetService.recordingCalendar(deviceId!, month));
  const recordedKeys = useMemo(() => calendarDayKeys(month, calendarQ.data?.items), [month, calendarQ.data]);
  const range = istDayRange(day);
  const recQ = useApiQuery(deviceId !== null ? `video:recordings:${deviceId}:${day}:${channel}` : null, () =>
    fleetService.recordings(deviceId!, { ...range, channel: channel === "all" ? undefined : Number(channel) })
  );
  const exportsQ = useApiQuery(deviceId !== null ? `video:exports:${deviceId}:${exportPage}` : null, () => fleetService.listExports({ deviceId: deviceId!, pageNumber: exportPage, pageSize: EXPORT_PAGE_SIZE }));

  const exportRows = useMemo(() => exportsQ.data?.items ?? [], [exportsQ.data]);
  const createdIds = created.deviceId === deviceId ? created.ids : [];
  const vehicleName = device?.name ?? (deviceId !== null ? `Device ${deviceId}` : "");
  const exportStatus = useExportStatus(deviceId, exportRows, createdIds, (job) =>
    toast.success("Clip ready", { description: "The MP4 can be downloaded from Clip exports." + (job.id !== undefined ? ` (job ${job.id})` : "") })
  );
  const jobs = exportRows.map(exportStatus.merged);
  /** An export already uploading for this exact segment: requesting it again would only duplicate the job. */
  const exportInProgress = (req: ExportRequest) => jobs.some((j) => exportPhase(j.status) === "pending" && sameSegment(j, req));

  const recordings = useMemo(() => [...(recQ.data?.items ?? [])].sort((a, b) => (a.beginTime ?? "").localeCompare(b.beginTime ?? "")), [recQ.data]);
  const is503 = (e: unknown) => isApiError(e) && e.status === 503;

  function pickDevice(v: string) {
    setDeviceId(v === "none" ? null : Number(v));
    setChannel("all");
    setExportPage(1);
    setPlayback(null);
  }

  /** Every Play click (and retry) gets a new attempt number, so the player remounts and fetches a fresh token. */
  function play(rec: RecordingDto) {
    setPlayback((p) => ({ rec, attempt: (p?.attempt ?? 0) + 1 }));
  }

  async function confirmExport() {
    if (!pendingExport) return;
    try {
      const job = await fleetService.requestExport(pendingExport);
      const forDevice = pendingExport.deviceId;
      if (typeof job.id === "number") {
        const id = job.id;
        setCreated((c) => (c.deviceId === forDevice ? { deviceId: forDevice, ids: [...c.ids, id] } : { deviceId: forDevice, ids: [id] }));
      }
      toast.success("Clip export requested", { description: `The device is preparing the video${job.status ? ` (${exportStatusLabel(job.status)})` : ""}. It will show as Ready in Clip exports.` });
      setExportPage(1);
      exportsQ.refetch();
    } catch (err) {
      toast.error("The server didn't accept the export", { description: describeApiError(err) });
    }
  }

  return (
    <div>
      <PageHeader
        title="Historical Video"
        description={device ? `${device.name ?? `Device ${device.id}`} · ${formatDate(range.from)}` : "Choose a device to see its recordings"}
        actions={
          deviceId !== null ? (
            <Button variant="outline" onClick={() => (calendarQ.refetch(), recQ.refetch(), exportsQ.refetch(), exportStatus.resume())} disabled={recQ.loading}>
              <RefreshCw className={recQ.refreshing ? "animate-spin" : undefined} /> Refresh
            </Button>
          ) : undefined
        }
      />

      <FilterBar className="mb-3">
        <FilterSelect
          label="Device"
          value={deviceId === null ? "none" : String(deviceId)}
          onChange={pickDevice}
          options={[
            { value: "none", label: devicesQ.data ? "Choose a device" : "Loading devices…" },
            ...devices.map((d) => ({ value: String(d.id), label: `${d.name ?? `Device ${d.id}`}${typeof d.cameraCount === "number" ? ` · ${d.cameraCount} cam` : ""}` })),
          ]}
          className="max-w-64"
        />
        <FilterSelect label="Channel" value={channel} onChange={setChannel} options={[{ value: "all", label: "All channels" }, ...channels.map((c) => ({ value: String(c), label: `Channel ${c}` }))]} />
      </FilterBar>
      {devicesQ.error ? <ApiErrorState error={devicesQ.error} onRetry={devicesQ.refetch} title="Couldn't load devices" compact className="mb-3" /> : null}

      {deviceId === null ? (
        <Panel>
          <EmptyState icon={Film} title="No device selected" description="Pick a device to load its recording calendar from the server." />
        </Panel>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          <div className="space-y-4">
            <Panel className="p-4">
              <RecordingCalendar
                selectedKey={day}
                onSelect={setDay}
                recordedKeys={recordedKeys}
                todayKey={today}
                month={month}
                onMonthChange={setMonth}
                footer={
                  calendarQ.error ? (
                    <span className="text-danger">{is503(calendarQ.error) ? "Calendar unavailable (HTTP 503)" : describeApiError(calendarQ.error)}</span>
                  ) : !calendarQ.data ? (
                    "Loading recorded days…"
                  ) : undefined
                }
              />
              {calendarQ.error ? (
                <Button variant="ghost" size="sm" className="mt-1" onClick={calendarQ.refetch}>
                  Try again
                </Button>
              ) : null}
            </Panel>
            <Panel>
              <EmptyState icon={PlayCircle} title="Watch a recording" description="Select a recording above and click Play to watch historical footage." className="py-6" />
            </Panel>
          </div>

          <div className="space-y-4">
            <Panel className="overflow-hidden">
              <PanelHeader title="Recordings" description={`${formatDate(range.from)} (IST)${channel !== "all" ? ` · channel ${channel}` : ""}`} />
              {recQ.error ? (
                <>
                  <ApiErrorState error={recQ.error} onRetry={recQ.refetch} title={is503(recQ.error) ? "Recordings unavailable" : undefined} compact />
                  {is503(recQ.error) ? <p className="-mt-2 px-6 pb-6 text-center text-xs text-ink-muted">The server answers 503 both when the device platform is unreachable and when nothing is stored, so this isn&apos;t shown as “no recordings”.</p> : null}
                </>
              ) : !recQ.data ? (
                <LoadingSkeleton variant="list" rows={5} />
              ) : recordings.length === 0 ? (
                <EmptyState icon={Clapperboard} title="No recordings" description="The server returned no recordings for this day." />
              ) : (
                <ul className="divide-y divide-line">
                  {recordings.map((r, i) => (
                    <RecordingRow key={r.id ?? i} rec={r} onPlay={play} onExport={canExport ? (req) => setPendingExport(req) : undefined} exportBusy={exportInProgress} deviceId={deviceId} />
                  ))}
                </ul>
              )}
            </Panel>

            <Panel className="overflow-hidden">
              <PanelHeader
                title="Clip exports"
                description="Jobs requested for this device"
                action={
                  exportsQ.data && exportsQ.data.total > EXPORT_PAGE_SIZE ? (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" disabled={exportPage <= 1} onClick={() => setExportPage((p) => p - 1)}>
                        Prev
                      </Button>
                      <span className="text-xs text-ink-muted tabular">
                        {exportPage} / {Math.ceil(exportsQ.data.total / EXPORT_PAGE_SIZE)}
                      </span>
                      <Button variant="ghost" size="sm" disabled={exportPage * EXPORT_PAGE_SIZE >= exportsQ.data.total} onClick={() => setExportPage((p) => p + 1)}>
                        Next
                      </Button>
                    </div>
                  ) : undefined
                }
              />
              {exportsQ.error ? (
                <ApiErrorState error={exportsQ.error} onRetry={exportsQ.refetch} compact />
              ) : !exportsQ.data ? (
                <LoadingSkeleton variant="list" rows={3} />
              ) : jobs.length === 0 ? (
                <EmptyState icon={Download} title="No exports" description="No clip exports have been requested for this device." className="py-8" />
              ) : (
                <ul className="divide-y divide-line">
                  {jobs.map((x, i) => (
                    <ExportRow
                      key={x.id ?? i}
                      job={x}
                      vehicleName={vehicleName}
                      problem={x.id !== undefined ? exportStatus.problems[x.id]?.message : undefined}
                      onRetry={canExport && deviceId !== null ? retryRequestFor(x, deviceId, (req) => setPendingExport(req)) : undefined}
                    />
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}

      {deviceId !== null ? (
        <PlaybackDialog
          deviceId={deviceId}
          deviceName={device?.name ?? `Device ${deviceId}`}
          request={playback}
          onRetry={() => playback && play(playback.rec)}
          onClose={() => setPlayback(null)}
        />
      ) : null}

      <ConfirmDialog
        open={pendingExport !== null}
        onOpenChange={(o) => !o && setPendingExport(null)}
        tone="default"
        title="Request a clip export?"
        description={
          pendingExport
            ? `Asks the device platform to upload channel ${pendingExport.channel} from ${formatDateTime(pendingExport.from)} to ${formatTime(pendingExport.to)}. This may use the device's mobile data.`
            : undefined
        }
        confirmLabel="Request export"
        onConfirm={confirmExport}
      />
    </div>
  );
}

/** `onExport` is omitted when the user may not request exports (no button is shown). */
function RecordingRow({
  rec,
  deviceId,
  onPlay,
  onExport,
  exportBusy,
}: {
  rec: RecordingDto;
  deviceId: number;
  onPlay: (rec: RecordingDto) => void;
  onExport?: (req: ExportRequest) => void;
  exportBusy: (req: ExportRequest) => boolean;
}) {
  const req = exportRequestFor(rec, deviceId);
  const busy = req !== null && exportBusy(req);
  const playable = playbackFor(rec) !== null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13px]">
      <span className="font-medium tabular">
        {rec.beginTime ? formatTime(rec.beginTime) : "—"} – {rec.endTime ? formatTime(rec.endTime) : "—"}
      </span>
      <span className="text-ink-muted">Channel {rec.channel ?? "—"}</span>
      {typeof rec.fileSizeMb === "number" ? <span className="text-ink-muted tabular">{rec.fileSizeMb} MB</span> : null}
      <span className={cn("ml-auto flex items-center gap-2")}>
        <Button size="sm" disabled={!playable} title={playable ? "Watch this recording" : "Missing channel or times"} onClick={() => onPlay(rec)}>
          <Play /> Play
        </Button>
        {onExport ? (
          <Button variant="outline" size="sm" disabled={!req || busy} title={!req ? "Missing channel or times" : busy ? "An export of this recording is already being prepared" : undefined} onClick={() => req && onExport(req)}>
            {busy ? <Loader2 className="animate-spin" /> : <Scissors />} {busy ? "Exporting…" : "Export clip"}
          </Button>
        ) : null}
      </span>
    </li>
  );
}

/** For a FAILED job: a new export of the same segment (POST /video/exports again), confirmed like any export. */
function retryRequestFor(job: ExportDto, deviceId: number, open: (req: ExportRequest) => void): (() => void) | undefined {
  if (exportPhase(job.status) !== "failed" || typeof job.channel !== "number" || !job.startTime || !job.endTime) return undefined;
  const req: ExportRequest = { deviceId, channel: job.channel, from: job.startTime, to: job.endTime };
  if (typeof job.dataType === "number") req.dataType = job.dataType;
  if (typeof job.streamType === "number") req.streamType = job.streamType;
  return () => open(req);
}

/** One clip export: Uploading → "Preparing video…", Ready → Download MP4, Failed → the server's error (+ request again). */
function ExportRow({ job: x, vehicleName, problem, onRetry }: { job: ExportDto; vehicleName: string; problem?: string; onRetry?: () => void }) {
  const phase = exportPhase(x.status);
  const url = safeHttpUrl(x.url);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13px]">
      <span className="tabular">
        {x.startTime ? formatDateTime(x.startTime) : "—"} → {x.endTime ? formatTime(x.endTime) : "—"}
      </span>
      <span className="text-ink-muted">Ch {x.channel ?? "—"}</span>
      <StatusBadge size="sm" tone={PHASE_TONE[phase]}>
        {exportStatusLabel(x.status)}
      </StatusBadge>
      {phase === "failed" ? <span className="text-xs text-danger">{x.error?.trim() || "The device couldn't upload this clip."}</span> : x.error ? <span className="text-xs text-danger">{x.error}</span> : null}
      {problem ? <span className="text-xs text-warning">{problem}</span> : null}
      <span className="ml-auto flex items-center gap-2">
        {phase === "pending" ? (
          problem ? null : (
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted" role="status">
              <Loader2 className="size-3.5 animate-spin" aria-hidden /> Preparing video…
            </span>
          )
        ) : phase === "failed" ? (
          onRetry ? (
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCcw /> Request again
            </Button>
          ) : null
        ) : url && phase === "ready" ? (
          <ClipDownload url={url} fileBase={clipFileBase(vehicleName, x)} />
        ) : url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-deep hover:underline">
            Download <ExternalLink className="size-3.5" aria-hidden />
          </a>
        ) : x.url ? (
          <span className="text-xs text-ink-subtle" title="The server returned a link that can't be opened (placeholder or non-web address)">
            Link not usable
          </span>
        ) : phase === "ready" ? (
          <span className="text-xs text-danger">Ready, but the server sent no download link</span>
        ) : (
          <span className="text-xs text-ink-subtle">No file yet</span>
        )}
      </span>
    </li>
  );
}
