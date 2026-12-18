"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, GitMerge, MapPin as MapPinIcon, MapPinOff, RefreshCw, Route as RouteIcon, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import { driverAppService } from "@/features/drive-vision/api/driver-app-service";
import { describeApiError } from "@/features/drive-vision/api/errors";
import type { JourneyDto, SegmentDecision, SegmentRow, StopCategory, StopRow } from "@/features/drive-vision/api/types";
import { STOP_CATEGORIES } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { useAccess, useCan } from "@/features/drive-vision/access/use-access";
import { canDriver } from "@/features/drive-vision/access/access-policy";
import { formatDateTime, formatSeconds } from "@/features/drive-vision/utils/format";
import { cn } from "@/lib/utils";
import { SlideOverPanel } from "../shared/slide-over-panel";
import { SeverityBadge } from "../shared/severity-badge";
import { ApiErrorState } from "../shared/api-states";
import { LoadingSkeleton } from "../shared/feedback";
import { StatusBadge } from "../shared/status-badge";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { FormField } from "../shared/form-field";
import { toast } from "../shared/toast-provider";
import { GeoMap } from "../map/geo-map";
import type { MapPin, MapRoute } from "../map/map-types";
import { formatMeters } from "../map/route-planner";
import {
  STOP_CATEGORY_LABEL,
  arrivalTone,
  dispatchStatusTone,
  gpsTone,
  humanizeCode,
  journeyDistanceText,
  journeyGeometry,
  journeyTimeline,
  segmentDistanceText,
  segmentTone,
  stopDecisionBody,
  stopDecisionProblem,
  stopReadOnlyReason,
  stopTone,
  type StopDecisionForm,
} from "./journey-model";

const t = (v?: string | null) => (v ? formatDateTime(v) : "—");
const secs = (v?: number | null) => (typeof v === "number" && Number.isFinite(v) ? formatSeconds(v) : "—");
const count = (v?: number | null) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "—");

export type JourneyMode = "fleet" | "driver";

/**
 * Journey detail for one dispatch: the driver's Start Trip → Complete Trip window (GET /dispatches/{id}/journey for
 * fleet users, GET /driver/dispatches/{id}/journey for the driver). Kept separate from the Master Trip Report, which
 * covers GPS departure → GPS arrival. Fleet users with dispatch.update may reconcile, classify stops and resolve
 * REVIEW segments; drivers with driver.app.work.execute may classify their own stops.
 */
export function JourneyPanel({ dispatchId, mode, onClose, onChanged, refreshKey = 0 }: { dispatchId: number | null; mode: JourneyMode; onClose: () => void; onChanged?: () => void; refreshKey?: number }) {
  const [version, setVersion] = useState(0);
  const q = useApiQuery(dispatchId !== null ? `journey:${mode}:${dispatchId}:${version}:${refreshKey}` : null, () => (mode === "fleet" ? operationsService.journey(dispatchId!) : driverAppService.journey(dispatchId!)));
  const [reconciled, setReconciled] = useState<{ id: number; journey: JourneyDto } | null>(null);
  const [confirmReconcile, setConfirmReconcile] = useState(false);
  const access = useAccess();
  const canUpdate = useCan("dispatch.update");
  const fleetWrite = mode === "fleet" && canUpdate;
  const canClassify = mode === "fleet" ? canUpdate : canDriver(access, "work.execute");
  const journey = reconciled && reconciled.id === dispatchId ? reconciled.journey : q.data;
  const reload = () => {
    setReconciled(null);
    setVersion((v) => v + 1);
    onChanged?.();
  };

  async function reconcile() {
    if (dispatchId === null) return;
    try {
      const fresh = await operationsService.reconcileJourney(dispatchId);
      setReconciled({ id: dispatchId, journey: fresh });
      toast.success("Journey reconciled", { description: "Showing the journey the server returned." });
      onChanged?.();
    } catch (err) {
      toast.error("The server couldn't reconcile this journey", { description: describeApiError(err) });
      throw err;
    }
  }

  const d = journey?.dispatch;
  return (
    <SlideOverPanel
      open={dispatchId !== null}
      onOpenChange={(o) => !o && (setReconciled(null), onClose())}
      width="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <RouteIcon className="size-4" aria-hidden /> {d?.title ?? (dispatchId !== null ? `Journey · dispatch ${dispatchId}` : "Journey")}
        </span>
      }
      description="Start Trip → Complete Trip window, as recorded by the server"
      footer={
        dispatchId !== null ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => (setReconciled(null), q.refetch())} disabled={q.refreshing}>
              <RefreshCw className={q.refreshing ? "animate-spin" : undefined} /> Refresh
            </Button>
            {fleetWrite ? (
              <Button onClick={() => setConfirmReconcile(true)} disabled={!journey}>
                <GitMerge /> Reconcile journey
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {q.error && !journey ? (
        <ApiErrorState error={q.error} onRetry={q.refetch} title="Couldn't load the journey" />
      ) : !journey ? (
        <LoadingSkeleton variant="list" rows={8} />
      ) : (
        <JourneyView journey={journey} mode={mode} canClassify={canClassify} canResolve={fleetWrite} onChanged={reload} />
      )}
      <ConfirmDialog
        open={confirmReconcile}
        onOpenChange={setConfirmReconcile}
        title="Reconcile this journey now?"
        description="The server re-links vendor trips and stops for this dispatch and returns the result. It already reconciles automatically; use this after late GPS data or a correction."
        confirmLabel="Reconcile"
        onConfirm={reconcile}
      />
    </SlideOverPanel>
  );
}

function Section({ title, icon: Icon, children, extra }: { title: string; icon: typeof RouteIcon; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        <Icon className="size-4 text-brand" aria-hidden /> {title}
        {extra}
      </h3>
      {children}
    </section>
  );
}

function Card({ label, value, sub, warn }: { label: string; value: string; sub?: string | null; warn?: boolean }) {
  return (
    <div className={cn("rounded-inner px-3 py-2", warn ? "bg-warning-soft" : "bg-surface-muted")}>
      <p className="text-[10.5px] font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
      <p className="text-[14px] font-bold break-words text-ink">{value}</p>
      {sub ? <p className={cn("text-[11px]", warn ? "font-medium text-ink" : "text-ink-muted")}>{sub}</p> : null}
    </div>
  );
}

/** Recorded GPS route on the journey map (line and legend). */
const ACTUAL_ROUTE_COLOR = "#142B4F";
/** Planned route on the journey map (line and legend). */
const PLANNED_ROUTE_COLOR = "#2563EB";

export function JourneyView({ journey, mode, canClassify, canResolve, onChanged }: { journey: JourneyDto; mode: JourneyMode; canClassify: boolean; canResolve: boolean; onChanged: () => void }) {
  const d = journey.dispatch ?? {};
  const s = journey.summary ?? {};
  const geo = useMemo(() => journeyGeometry(journey), [journey]);
  const timeline = useMemo(() => journeyTimeline(journey), [journey]);
  const dist = journeyDistanceText(s);
  const [stopEdit, setStopEdit] = useState<{ stop: StopRow; form: StopDecisionForm } | null>(null);
  const [segEdit, setSegEdit] = useState<{ seg: SegmentRow; decision: SegmentDecision; note: string } | null>(null);

  const routes: MapRoute[] = [
    // Planned route: bright blue, 6 px, full opacity over a 9.5 px white outline, so it stands out from roads at any zoom
    // and on Satellite / Hybrid. Drawn first: where the routes overlap, the recorded navy line lies on top of it.
    ...(geo.planned.length > 1 ? [{ id: "planned", points: geo.planned, color: PLANNED_ROUTE_COLOR, weight: 6, opacity: 1 }] : []),
    // Recorded GPS route: dark navy, 5 px, over the map's thin white casing, so it reads on Roadmap, Satellite and Hybrid.
    ...(geo.actual.length > 1 ? [{ id: "actual", points: geo.actual, color: ACTUAL_ROUTE_COLOR, weight: 5, opacity: 0.95 }] : []),
  ];
  const pins: MapPin[] = [
    ...(geo.origin ? [{ id: "origin", kind: "start" as const, ...geo.origin, title: `Origin${d.origin ? ` · ${d.origin}` : ""}`, glyph: "S" }] : []),
    ...(geo.destination ? [{ id: "destination", kind: "end" as const, ...geo.destination, title: `Destination${d.destination ? ` · ${d.destination}` : ""}`, glyph: "E" }] : []),
    ...geo.waypoints.map((w, i) => ({ id: `wp-${i}`, kind: "stop" as const, lat: w.lat, lon: w.lon, title: w.title, glyph: `W${i + 1}` })),
    ...geo.stops.map((p) => ({ id: `stop-${p.id}`, kind: "stop" as const, lat: p.lat, lon: p.lon, title: p.title, glyph: "P" })),
    ...geo.alerts.map((a, i) => ({ id: `al-${i}`, kind: "alarm" as const, lat: a.lat, lon: a.lon, title: a.title })),
  ];
  const fit = [...geo.planned, ...geo.actual, ...pins.map((p) => ({ lat: p.lat, lon: p.lon }))];

  async function saveStop() {
    if (!stopEdit || typeof stopEdit.stop.id !== "number" || typeof d.id !== "number") return;
    const problem = stopDecisionProblem(stopEdit.form);
    if (problem) throw new Error(problem);
    try {
      const body = stopDecisionBody(stopEdit.form);
      if (mode === "fleet") await operationsService.classifyStop(d.id, stopEdit.stop.id, body);
      else await driverAppService.classifyStop(d.id, stopEdit.stop.id, body);
      toast.success(body.status === "CONFIRMED" ? "Stop confirmed" : "Stop rejected");
      onChanged();
    } catch (err) {
      toast.error("The server rejected the stop classification", { description: describeApiError(err) });
      throw err;
    }
  }

  async function resolve() {
    if (!segEdit || typeof segEdit.seg.id !== "number") return;
    const dispatchId = segEdit.seg.dispatchId ?? d.id;
    if (typeof dispatchId !== "number") return;
    try {
      const res = await operationsService.resolveSegment(dispatchId, segEdit.seg.id, { decision: segEdit.decision, ...(segEdit.note.trim() ? { note: segEdit.note.trim() } : {}) });
      toast.success(segEdit.decision === "ACCEPT" ? "Segment accepted" : "Segment rejected", { description: res.status ? `Server status: ${res.status}` : undefined });
      onChanged();
    } catch (err) {
      toast.error("The server rejected the decision", { description: describeApiError(err) });
      throw err;
    }
  }

  return (
    <div className="space-y-6 pb-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge size="sm" tone={dispatchStatusTone(d.status)}>
          {humanizeCode(d.status, "Status not reported")}
        </StatusBadge>
        {d.gpsStatus ? (
          <StatusBadge size="sm" tone={gpsTone(d.gpsStatus)}>
            GPS · {humanizeCode(d.gpsStatus)}
          </StatusBadge>
        ) : null}
        {d.arrivalStatus ? (
          <StatusBadge size="sm" tone={arrivalTone(d.arrivalStatus)}>
            Arrival · {humanizeCode(d.arrivalStatus)}
          </StatusBadge>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-inner bg-surface-muted p-3 text-[12.5px]">
        {(
          [
            ["Driver", d.driverName ?? "—"],
            ["Vehicle", d.deviceName ?? d.terminalNo ?? "—"],
            ["Origin", d.origin ?? "—"],
            ["Destination", d.destination ?? "—"],
            ["Start Trip (driver)", t(d.driverStartedAt)],
            ["Complete Trip (driver)", t(d.driverCompletedAt)],
            ["GPS departure", t(d.systemStartedAt)],
            ["GPS arrival", t(d.systemCompletedAt)],
            ["Coverage", `${t(s.coverageStart)} → ${s.coverageEnd ? t(s.coverageEnd) : "ongoing"}`],
            ["Methods", [d.startMethod ? `start ${humanizeCode(d.startMethod).toLowerCase()}` : null, d.completionMethod ? `completion ${humanizeCode(d.completionMethod).toLowerCase()}` : null].filter(Boolean).join(" · ") || "—"],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[11px] text-ink-muted">{k}</dt>
            <dd className="font-medium break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>

      <Section title="Summary" icon={CheckCircle2}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Card label="Distance" value={dist.value} sub={dist.incomplete ? "Distance incomplete" : "Counted segments only"} warn={dist.incomplete} />
          <Card label="Planned" value={formatMeters(s.plannedDistanceM ?? d.estimatedDistanceM)} sub={typeof (s.plannedDurationS ?? d.estimatedDurationS) === "number" ? secs(s.plannedDurationS ?? d.estimatedDurationS) : null} />
          <Card label="Driving time" value={secs(s.drivingSeconds)} sub={typeof s.coverageSeconds === "number" ? `of ${secs(s.coverageSeconds)} covered` : null} />
          <Card label="Trip segments" value={count(s.tripSegmentCount)} sub={[s.partialSegmentCount ? `${s.partialSegmentCount} partial` : null, s.reviewSegmentCount ? `${s.reviewSegmentCount} in review` : null].filter(Boolean).join(" · ") || null} warn={!!s.reviewSegmentCount} />
          <Card
            label="Stops"
            value={count(s.stopCount)}
            sub={[typeof s.stopSeconds === "number" ? secs(s.stopSeconds) : null, s.unconfirmedStopCount ? `${s.unconfirmedStopCount} unconfirmed` : null, ...Object.entries(s.stopsByCategory ?? {}).filter(([, n]) => typeof n === "number" && n > 0).map(([k, n]) => `${n} ${(STOP_CATEGORY_LABEL[k as StopCategory] ?? k).toLowerCase()}`)].filter(Boolean).join(" · ") || null}
          />
          <Card label="Tracking gaps" value={count(s.trackingGapCount)} sub={typeof s.trackingGapSeconds === "number" && s.trackingGapSeconds > 0 ? secs(s.trackingGapSeconds) : null} />
          <Card label="Alerts" value={count(s.alertCount)} />
        </div>
      </Section>

      <Section title="Route" icon={MapPinIcon}>
        {fit.length === 0 ? (
          <div className="grid h-[160px] place-items-center rounded-inner bg-surface-muted text-center text-[13px] text-ink-muted">
            <span>
              <MapPinOff className="mx-auto mb-1 size-5" aria-hidden />
              No coordinates to draw: no planned route, no recorded GPS points and no located places.
            </span>
          </div>
        ) : (
          <div className="h-[300px] overflow-hidden rounded-inner">
            <GeoMap
              ariaLabel="Journey route"
              className="h-full min-h-0"
              routes={routes}
              pins={pins}
              fitPoints={fit}
              fitKey={`${d.id}:${fit.length}`}
              showLegend
              legend={[
                ...(geo.planned.length > 1 ? [{ label: "Planned route", color: PLANNED_ROUTE_COLOR }] : []),
                ...(geo.actual.length > 1 ? [{ label: "Actual GPS route", color: ACTUAL_ROUTE_COLOR }] : []),
              ]}
              dataNote="Planned polyline and recorded GPS points from the journey API"
            />
          </div>
        )}
        <p className="text-[11px] text-ink-subtle">
          {geo.actual.length} GPS point{geo.actual.length === 1 ? "" : "s"} plotted
          {typeof journey.route?.storedPointCount === "number" ? ` of ${journey.route.storedPointCount} stored` : ""}
          {geo.skippedPoints ? ` · ${geo.skippedPoints} without usable coordinates skipped` : ""}
          {journey.route?.truncated ? " · the server truncated the route" : ""}
          {geo.planned.length < 2 ? " · no planned route" : ""}
        </p>
      </Section>

      <Section title="Vendor trip segments" icon={GitMerge}>
        {(journey.tripSegments ?? []).length === 0 ? (
          <p className="text-[12.5px] text-ink-muted">No vendor trips are linked to this journey yet.</p>
        ) : (
          <ul className="space-y-2">
            {(journey.tripSegments ?? []).map((g, i) => (
              <li key={g.id ?? i}>
                <SegmentCard seg={g} actions={canResolve && g.status === "REVIEW" ? (decision) => setSegEdit({ seg: g, decision, note: "" }) : undefined} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Stops" icon={Clock}>
        {(journey.stops ?? []).length === 0 ? (
          <p className="text-[12.5px] text-ink-muted">No stops or tracking gaps detected.</p>
        ) : (
          <ul className="divide-y divide-line rounded-inner border border-line">
            {(journey.stops ?? []).map((st, i) => {
              const readOnly = stopReadOnlyReason(st);
              return (
                <li key={st.id ?? i} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-[12.5px]">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
                      {st.kind === "TRACKING_GAP" ? "Tracking gap" : "Stop"} · {t(st.startTime)} → {t(st.endTime)}
                      <StatusBadge size="sm" tone={stopTone(st.status)}>
                        {humanizeCode(st.status)}
                      </StatusBadge>
                      {st.category ? (
                        <StatusBadge size="sm" tone="brand">
                          {STOP_CATEGORY_LABEL[st.category] ?? st.category}
                        </StatusBadge>
                      ) : null}
                    </p>
                    <p className="text-[11.5px] text-ink-muted">
                      {[secs(st.durationSeconds), typeof st.engineOffSeconds === "number" ? `engine off ${secs(st.engineOffSeconds)}` : null, st.locationSource ? `location from ${humanizeCode(st.locationSource).toLowerCase()}` : null, st.note ? `“${st.note}”` : null].filter(Boolean).join(" · ")}
                    </p>
                    {readOnly && st.status === "OBSOLETE" ? <p className="text-[11px] text-ink-subtle">{readOnly}</p> : null}
                  </div>
                  {canClassify && !readOnly ? (
                    <Button size="sm" variant="outline" onClick={() => setStopEdit({ stop: st, form: { status: st.status === "REJECTED" ? "REJECTED" : "CONFIRMED", category: st.category ?? "", note: st.note ?? "" } })}>
                      Classify
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[11px] text-ink-subtle">Stops are never confirmed automatically.</p>
      </Section>

      <Section title="Alerts" icon={TriangleAlert}>
        {(journey.alerts ?? []).length === 0 ? (
          <p className="text-[12.5px] text-ink-muted">No alerts in this journey.</p>
        ) : (
          <ul className="space-y-1 text-[12.5px]">
            {(journey.alerts ?? []).map((a, i) => (
              <li key={a.id ?? i} className="flex flex-wrap items-center gap-1.5">
                <AlertTriangle className="size-3.5 text-serious" aria-hidden />
                <span className="font-medium">{a.alarmName ?? "Alert"}</span>
                <SeverityBadge severityName={a.severityName} severity={a.severity} unknown="hide" />
                <span className="text-ink-muted">· {t(a.alarmTime)}</span>
                {a.handlingStatus ? <span className="text-ink-muted">· {humanizeCode(a.handlingStatus)}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Timeline" icon={Clock}>
        {timeline.length === 0 ? (
          <p className="text-[12.5px] text-ink-muted">No timestamps recorded yet.</p>
        ) : (
          <ol className="relative space-y-2 border-l border-line pl-4 text-[12.5px]">
            {timeline.map((e) => (
              <li key={e.key}>
                <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-brand" aria-hidden />
                <span className="font-medium tabular">{t(e.time)}</span> · {e.title}
                {e.detail ? <span className="text-ink-muted"> · {e.detail}</span> : null}
              </li>
            ))}
          </ol>
        )}
      </Section>

      {journey.shift ? (
        <Section title="Shift" icon={Clock}>
          <p className="text-[12.5px] text-ink">
            Shift #{journey.shift.id ?? "?"} · {t(journey.shift.startedAt)} → {journey.shift.endedAt ? t(journey.shift.endedAt) : "open"}
            {journey.shift.activeVendorTrip?.tripId ? ` · vendor trip ${journey.shift.activeVendorTrip.tripId} active since ${t(journey.shift.activeVendorTrip.startTime)}` : ""}
          </p>
        </Section>
      ) : null}

      <ConfirmDialog
        open={stopEdit !== null}
        onOpenChange={(o) => !o && setStopEdit(null)}
        title="Classify this stop"
        description={stopEdit ? `${t(stopEdit.stop.startTime)} → ${t(stopEdit.stop.endTime)}. Confirming needs a category; rejecting clears it.` : undefined}
        confirmLabel="Save"
        confirmDisabled={!stopEdit || stopDecisionProblem(stopEdit.form) !== null}
        onConfirm={saveStop}
      >
        {stopEdit ? (
          <div className="space-y-3">
            <FormField id="stop-status" label="Decision" required>
              <Select value={stopEdit.form.status} onValueChange={(v) => setStopEdit({ ...stopEdit, form: { ...stopEdit.form, status: v as "CONFIRMED" | "REJECTED", category: v === "REJECTED" ? "" : stopEdit.form.category } })}>
                <SelectTrigger id="stop-status" className="w-full">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CONFIRMED">Confirm — a real stop</SelectItem>
                  <SelectItem value="REJECTED">Reject — not a stop</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            {stopEdit.form.status === "CONFIRMED" ? (
              <FormField id="stop-category" label="Category" required error={!stopEdit.form.category ? "Required to confirm" : undefined}>
                <Select value={stopEdit.form.category} onValueChange={(v) => setStopEdit({ ...stopEdit, form: { ...stopEdit.form, category: v as StopCategory } })}>
                  <SelectTrigger id="stop-category" className="w-full">
                    <SelectValue placeholder="Choose a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {STOP_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {STOP_CATEGORY_LABEL[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            ) : null}
            <FormField id="stop-note" label="Note (optional)" error={stopEdit.form.note.length > 500 ? "Use 500 characters or fewer." : undefined}>
              <Textarea id="stop-note" rows={2} maxLength={500} value={stopEdit.form.note} onChange={(e) => setStopEdit({ ...stopEdit, form: { ...stopEdit.form, note: e.target.value } })} />
            </FormField>
          </div>
        ) : null}
      </ConfirmDialog>

      <SegmentDecisionDialog edit={segEdit} onChange={setSegEdit} onConfirm={resolve} />
    </div>
  );
}

/** One vendor trip segment: original times, coverage, match type, counted distance/duration, isolation, review reason. */
export function SegmentCard({ seg: g, actions }: { seg: SegmentRow; actions?: (decision: SegmentDecision) => void }) {
  return (
    <div className="rounded-inner border border-line px-3 py-2.5 text-[12.5px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
          Vendor trip {g.tripId ?? "—"}
          <StatusBadge size="sm" tone={segmentTone(g.status)}>
            {humanizeCode(g.status)}
          </StatusBadge>
          {g.partial ? (
            <StatusBadge size="sm" tone="info">
              Partial segment
            </StatusBadge>
          ) : null}
          {g.matchType ? <span className="text-[11px] font-normal text-ink-muted">· {humanizeCode(g.matchType)}</span> : null}
        </p>
        {actions ? (
          <span className="inline-flex gap-1">
            <Button size="sm" variant="outline" onClick={() => actions("REJECT")}>
              Reject
            </Button>
            <Button size="sm" onClick={() => actions("ACCEPT")}>
              Accept
            </Button>
          </span>
        ) : null}
      </div>
      <dl className="mt-1.5 grid gap-x-4 gap-y-0.5 text-[11.5px] sm:grid-cols-2">
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Vendor trip</dt>
          <dd className="text-right tabular">
            {t(g.tripStartTime)} → {g.tripEndTime ? t(g.tripEndTime) : "running"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Coverage</dt>
          <dd className="text-right tabular">
            {t(g.coverageStart)} → {g.coverageEnd ? t(g.coverageEnd) : "ongoing"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Counted distance</dt>
          <dd className="text-right">{segmentDistanceText(g)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Counted duration</dt>
          <dd className="text-right">{secs(g.countedSeconds)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Distance isolation</dt>
          <dd className="text-right">{g.distanceIsolated === true ? "Isolated to coverage" : g.distanceIsolated === false ? "Not isolated" : "—"}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-muted">Vendor trip distance</dt>
          <dd className="text-right">{typeof g.tripDistanceKm === "number" ? `${g.tripDistanceKm} km (whole trip)` : "—"}</dd>
        </div>
      </dl>
      {g.reviewReason ? <p className="mt-1.5 rounded-inner bg-warning-soft px-2 py-1 text-[11.5px] text-ink">Review reason: {g.reviewReason}</p> : null}
      {g.resolvedAt ? (
        <p className="mt-1 text-[11px] text-ink-muted">
          Resolved {t(g.resolvedAt)}
          {g.resolutionNote ? ` · “${g.resolutionNote}”` : ""}
        </p>
      ) : null}
    </div>
  );
}

export function SegmentDecisionDialog({ edit, onChange, onConfirm }: { edit: { seg: SegmentRow; decision: SegmentDecision; note: string } | null; onChange: (e: { seg: SegmentRow; decision: SegmentDecision; note: string } | null) => void; onConfirm: () => Promise<void> }) {
  return (
    <ConfirmDialog
      open={edit !== null}
      onOpenChange={(o) => !o && onChange(null)}
      tone={edit?.decision === "REJECT" ? "danger" : "default"}
      title={edit?.decision === "ACCEPT" ? "Accept this segment?" : "Reject this segment?"}
      description={
        edit
          ? `Vendor trip ${edit.seg.tripId ?? "?"} for ${edit.seg.dispatchTitle ?? `dispatch ${edit.seg.dispatchId ?? "?"}`}. ${edit.decision === "ACCEPT" ? "Accepted segments count toward this journey's distance." : "Rejected segments are not counted and stay rejected on later reconciliations."}`
          : undefined
      }
      confirmLabel={edit?.decision === "ACCEPT" ? "Accept" : "Reject"}
      confirmDisabled={(edit?.note.length ?? 0) > 500}
      onConfirm={onConfirm}
    >
      {edit ? (
        <FormField id="seg-note" label="Resolution note (optional)" error={edit.note.length > 500 ? "Use 500 characters or fewer." : undefined}>
          <Textarea id="seg-note" rows={2} maxLength={500} value={edit.note} onChange={(e) => onChange({ ...edit, note: e.target.value })} />
        </FormField>
      ) : null}
    </ConfirmDialog>
  );
}
