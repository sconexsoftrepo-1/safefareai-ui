"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, FileText, Filter, Loader2, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/features/drive-vision/access/use-access";
import { collectPages } from "@/features/drive-vision/api/fleet-service";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import { loadTripReport, tripReportService, type TripListResult, type TripReportResult } from "@/features/drive-vision/api/trip-report-service";
import type { TripRow } from "@/features/drive-vision/api/types-trip-report";
import { vehicleRegistryService } from "@/features/drive-vision/api/vehicle-registry-service";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { cn } from "@/lib/utils";
import { DataSourceBadge, DataSourceNotice } from "../shared/api-states";
import { DataTable, type DataTableColumn } from "../shared/data-table";
import { FilterSelect } from "../shared/filter-bar";
import { FormField, fieldA11y } from "../shared/form-field";
import { LoadingSkeleton } from "../shared/feedback";
import { Panel } from "../shared/panel";
import { SlideOverPanel } from "../shared/slide-over-panel";
import { toast } from "../shared/toast-provider";
import { GeoMap } from "../map/geo-map";
import type { MapPin } from "../map/map-types";
import { buildReportDocument, cellText, type Block, type ReportDocument } from "./trip-report-sections";
import type { StaticMapType } from "./trip-route-map";
import {
  DASH,
  DEFAULT_TRIP_PAGE_SIZE,
  HAS_ALERTS_OPTIONS,
  SEVERITY_OPTIONS,
  TRIP_PAGE_SIZES,
  activeFilterCount,
  defaultTripFilters,
  describeTripReportError,
  fmtCount,
  formatTripReportTimestamp,
  fmtDuration,
  fmtKm,
  fmtSpeed,
  isNum,
  summaryCards,
  tripListQuery,
  tripStatusLabel,
  validateTripFilters,
  vehicleLabel,
  type TripFilterForm,
} from "./trip-reports-model";

/**
 * Trip Reports tab of the Reports screen (the screen itself requires report.read, the permission of both endpoints).
 *
 * List: GET /reports/trips with the applied filters, one page at a time (pageNumber / pageSize; total from the API).
 * Filters apply only on "Apply filters" (or Enter), so typing never sends a request. Pagination keeps the applied
 * filters. The per-trip report (GET /reports/trips/{id}) is requested only on View report / Download PDF, at most once
 * at a time per trip; the PDF is generated in the browser with lazily loaded jsPDF.
 */

type Busy = "view" | "pdf";

export function ErrorBox({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const e = describeTripReportError(error);
  return (
    <div role="alert" className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
      <div className="mb-3 grid size-11 place-items-center rounded-full bg-danger-soft text-danger">
        <TriangleAlert className="size-5" aria-hidden />
      </div>
      <p className="text-sm font-semibold text-ink">{e.title}</p>
      <p className="mt-1 max-w-md text-[13px] text-ink-muted">{e.message}</p>
      {e.meta ? <p className="mt-1 font-mono text-[11px] break-all text-ink-subtle">{e.meta}</p> : null}
      {onRetry && e.retry ? (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RotateCcw /> Try again
        </Button>
      ) : null}
    </div>
  );
}

export function TripReportsPanel() {
  const access = useAccess();
  const [now] = useState(() => new Date());
  const [draft, setDraft] = useState<TripFilterForm>(() => defaultTripFilters(now));
  const [applied, setApplied] = useState<TripFilterForm>(draft);
  const [errors, setErrors] = useState<ReturnType<typeof validateTripFilters>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_TRIP_PAGE_SIZE);
  const [busy, setBusy] = useState<Record<number, Busy>>({});
  const [pdfError, setPdfError] = useState<{ tripId: number; error: unknown } | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [mapType, setMapType] = useState<StaticMapType>("roadmap");
  const mapTypeRef = useRef(mapType);
  useEffect(() => {
    mapTypeRef.current = mapType;
  }, [mapType]);
  const busyRef = useRef(new Set<number>());

  const query = useMemo(() => tripListQuery(applied, page, pageSize), [applied, page, pageSize]);
  const listQ = useApiQuery<TripListResult>(`reports:trips:${JSON.stringify(query)}`, () => tripReportService.listTrips(query));

  // Filter dropdowns reuse existing list endpoints, only when the user may read them.
  const canVehicles = access.screens.has("vehicleRegistry");
  const canDrivers = access.screens.has("drivers");
  const vehiclesQ = useApiQuery(canVehicles ? "reports:trip-filter:vehicles" : null, () => vehicleRegistryService.listAllVehicles({}, 5));
  const driversQ = useApiQuery(canDrivers ? "reports:trip-filter:drivers" : null, () => collectPages((pageNumber) => operationsService.listDrivers({ pageNumber, pageSize: 100 }), 5));
  const vehicleOptions = useMemo(
    () => [{ value: "all", label: "All vehicles" }, ...(vehiclesQ.data?.items ?? []).filter((v) => isNum(v.id)).map((v) => ({ value: String(v.id), label: v.vehicleNumber ?? `Vehicle ${v.id}` }))],
    [vehiclesQ.data]
  );
  const driverOptions = useMemo(
    () => [{ value: "all", label: "All drivers" }, ...(driversQ.data?.items ?? []).filter((d) => isNum(d.id)).map((d) => ({ value: String(d.id), label: d.name ?? `Driver ${d.id}` }))],
    [driversQ.data]
  );

  const edit = (patch: Partial<TripFilterForm>) => setDraft((d) => ({ ...d, ...patch }));
  const apply = (form: TripFilterForm) => {
    const errs = validateTripFilters(form, new Date());
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setApplied(form);
    setPage(1);
  };
  const clear = () => {
    const fresh = defaultTripFilters(new Date());
    setDraft(fresh);
    setErrors({});
    setApplied(fresh);
    setPage(1);
  };

  const setRowBusy = (tripId: number, state: Busy | null) =>
    setBusy((b) => {
      const next = { ...b };
      if (state) next[tripId] = state;
      else delete next[tripId];
      return next;
    });

  const downloadPdf = useCallback(async (tripId: number) => {
    if (busyRef.current.has(tripId)) return; // one PDF per trip at a time
    busyRef.current.add(tripId);
    setRowBusy(tripId, "pdf");
    setPdfError(null);
    try {
      const { data } = await loadTripReport(tripId);
      const { downloadTripReportPdf } = await import("./trip-report-pdf");
      const result = await downloadTripReportPdf(data, tripId, { mapType: mapTypeRef.current });
      if (result.map === "not-included") toast.warning(`Downloaded ${result.name} without the route map`, { description: result.mapMessage ?? undefined });
      else toast.success(`Downloaded ${result.name}`);
    } catch (error) {
      setPdfError({ tripId, error });
    } finally {
      busyRef.current.delete(tripId);
      setRowBusy(tripId, null);
    }
  }, []);

  const columns: DataTableColumn<TripRow>[] = [
    { id: "trip", header: "Trip ID", cell: (r) => <span className="font-mono text-[12px] tabular">{isNum(r.tripId) ? r.tripId : DASH}</span> },
    {
      id: "vehicle",
      header: "Vehicle",
      cell: (r) => (
        <div className="min-w-0 max-w-44">
          <p className="truncate font-medium" title={vehicleLabel(r)}>
            {vehicleLabel(r)}
          </p>
          {r.vehicleNumber && r.deviceName ? <p className="truncate text-[11px] text-ink-muted">{r.deviceName}</p> : null}
        </div>
      ),
    },
    { id: "driver", header: "Driver", hideBelow: "md", cell: (r) => <span className="block max-w-40 truncate" title={r.driverName ?? undefined}>{r.driverName?.trim() || DASH}</span> },
    { id: "start", header: "Start", cell: (r) => <span className="whitespace-nowrap tabular">{formatTripReportTimestamp(r.startTime)}</span> },
    { id: "end", header: "End", hideBelow: "lg", cell: (r) => <span className="whitespace-nowrap tabular">{r.inProgress === true && !r.endTime ? "In progress" : formatTripReportTimestamp(r.endTime)}</span> },
    { id: "duration", header: "Duration", align: "right", hideBelow: "sm", cell: (r) => <span className="whitespace-nowrap tabular">{fmtDuration(r.durationSeconds)}</span> },
    { id: "distance", header: "Distance", align: "right", cell: (r) => <span className="whitespace-nowrap tabular">{fmtKm(r.distanceKm)}</span> },
    { id: "avg", header: "Avg speed", align: "right", hideBelow: "xl", cell: (r) => <span className="whitespace-nowrap tabular">{fmtSpeed(r.avgSpeedKmh)}</span> },
    { id: "max", header: "Max speed", align: "right", hideBelow: "xl", cell: (r) => <span className="whitespace-nowrap tabular">{fmtSpeed(r.maxSpeedKmh)}</span> },
    { id: "alerts", header: "Alerts", align: "right", hideBelow: "md", cell: (r) => <span className="tabular">{fmtCount(r.alertCount)}</span> },
    {
      id: "status",
      header: "Status",
      hideBelow: "lg",
      cell: (r) => (
        <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", r.inProgress === true ? "bg-info-soft text-info" : r.inProgress === false ? "bg-success-soft text-success" : "text-ink-subtle")}>{tripStatusLabel(r.inProgress)}</span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      align: "right",
      cell: (r) => {
        if (!isNum(r.tripId)) return <span className="text-ink-subtle">{DASH}</span>;
        const id = r.tripId;
        const state = busy[id];
        return (
          <div className="flex justify-end gap-1.5" data-trip-actions={id}>
            <Button variant="outline" size="xs" onClick={() => setViewing(id)} aria-label={`View report for trip ${id}`}>
              <Eye /> <span className="max-sm:sr-only">View</span>
            </Button>
            <Button variant="brand" size="xs" onClick={() => void downloadPdf(id)} disabled={state === "pdf"} aria-busy={state === "pdf"} aria-label={`Download PDF for trip ${id}`} data-download-trip={id}>
              {state === "pdf" ? <Loader2 className="animate-spin" /> : <Download />} <span className="max-sm:sr-only">{state === "pdf" ? "Preparing…" : "PDF"}</span>
            </Button>
          </div>
        );
      },
    },
  ];

  const data = listQ.data?.data;
  const trips = data?.trips ?? [];
  const cards = summaryCards(data?.totals);
  const filtersOn = activeFilterCount(applied);
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);

  return (
    <div className="space-y-3" data-trip-reports="">
      <Panel className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply(draft);
          }}
          aria-label="Trip report filters"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FormField id="trf-from" label="From (IST)" error={errors.from}>
              <Input {...fieldA11y("trf-from", errors.from)} type="datetime-local" value={draft.from} onChange={(e) => edit({ from: e.target.value })} />
            </FormField>
            <FormField id="trf-to" label="To (IST)" error={errors.to} hint="Blank = now">
              <Input {...fieldA11y("trf-to", errors.to, "x")} type="datetime-local" value={draft.to} onChange={(e) => edit({ to: e.target.value })} />
            </FormField>
            <FormField id="trf-vehicle" label="Vehicle" hint={!canVehicles ? "Vehicle list needs vehicle access" : vehiclesQ.error ? "Couldn't load vehicles" : undefined}>
              <FilterSelect label="Vehicle" value={draft.vehicleId} onChange={(v) => edit({ vehicleId: v })} options={vehicleOptions} className="w-full" />
            </FormField>
            <FormField id="trf-driver" label="Driver" hint={!canDrivers ? "Driver list needs driver access" : driversQ.error ? "Couldn't load drivers" : undefined}>
              <FilterSelect label="Driver" value={draft.driverId} onChange={(v) => edit({ driverId: v })} options={driverOptions} className="w-full" />
            </FormField>
            <FormField id="trf-min" label="Min distance (km)" error={errors.minDistanceKm}>
              <Input {...fieldA11y("trf-min", errors.minDistanceKm)} type="number" inputMode="decimal" min={0} step="0.1" value={draft.minDistanceKm} onChange={(e) => edit({ minDistanceKm: e.target.value })} />
            </FormField>
            <FormField id="trf-max" label="Max distance (km)" error={errors.maxDistanceKm}>
              <Input {...fieldA11y("trf-max", errors.maxDistanceKm)} type="number" inputMode="decimal" min={0} step="0.1" value={draft.maxDistanceKm} onChange={(e) => edit({ maxDistanceKm: e.target.value })} />
            </FormField>
            <FormField id="trf-alerts" label="Alerts">
              <FilterSelect label="Has alerts" value={draft.hasAlerts} onChange={(v) => edit({ hasAlerts: v })} options={[...HAS_ALERTS_OPTIONS]} className="w-full" />
            </FormField>
            <FormField id="trf-sev" label="Max severity">
              <FilterSelect label="Maximum severity" value={draft.maxSeverity} onChange={(v) => edit({ maxSeverity: v })} options={SEVERITY_OPTIONS} className="w-full" />
            </FormField>
            <FormField id="trf-keyword" label="Keyword" className="sm:col-span-2" hint="Applied with the other filters">
              <Input {...fieldA11y("trf-keyword", undefined, "x")} type="search" value={draft.keyword} placeholder="Vehicle, driver, place…" maxLength={100} onChange={(e) => edit({ keyword: e.target.value })} />
            </FormField>
            <div className="flex items-end gap-2 sm:col-span-2 lg:justify-end">
              <Button type="button" variant="outline" onClick={clear}>
                <X /> Clear filters
              </Button>
              <Button type="submit" variant="brand" disabled={listQ.loading && !dirty}>
                {listQ.loading || listQ.refreshing ? <Loader2 className="animate-spin" /> : <Filter />} Apply filters
              </Button>
            </div>
          </div>
        </form>
        {/* <p className="mt-3 text-[11.5px] text-ink-muted">
          {filtersOn ? `${filtersOn} filter${filtersOn === 1 ? "" : "s"} applied · ` : ""}Trip status and sort order aren&apos;t offered: the API documents no values for them.
        </p> */}
      </Panel>

      <DataSourceNotice source={listQ.data?.source} />

      {cards.length ? (
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6" aria-label="Trip totals">
          {cards.map((c) => (
            <div key={c.id} className="rounded-card border border-line bg-surface px-3.5 py-3 shadow-card" data-summary={c.id}>
              <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">{c.label}</p>
              <p className="mt-1 text-lg font-bold text-ink tabular">{c.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {pdfError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-ink">
          <TriangleAlert className="size-4 shrink-0 text-danger" aria-hidden />
          <span className="min-w-0 flex-1">
            <strong>Couldn&apos;t create the PDF for trip {pdfError.tripId}.</strong> {describeTripReportError(pdfError.error).message}{" "}
            {describeTripReportError(pdfError.error).meta ? <span className="font-mono text-[11px] text-ink-muted">({describeTripReportError(pdfError.error).meta})</span> : null}
          </span>
          {describeTripReportError(pdfError.error).retry ? (
            <Button size="sm" variant="outline" onClick={() => void downloadPdf(pdfError.tripId)}>
              <RotateCcw /> Retry
            </Button>
          ) : null}
          <Button size="icon-sm" variant="ghost" onClick={() => setPdfError(null)} aria-label="Dismiss">
            <X />
          </Button>
        </div>
      ) : null}

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <p className="text-[13px] text-ink-muted" aria-live="polite">
            {listQ.data ? `${fmtCount(listQ.data.total)} trip${listQ.data.total === 1 ? "" : "s"} · page ${page} of ${Math.max(1, Math.ceil(listQ.data.total / pageSize))}` : listQ.error ? "Couldn't load trips" : "Loading trips…"}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <DataSourceBadge source={listQ.data?.source} />
            <FilterSelect
              label="PDF map view"
              value={mapType}
              onChange={setMapType}
              options={[
                { value: "roadmap", label: "PDF map: Roadmap" },
                { value: "satellite", label: "PDF map: Satellite" },
                { value: "hybrid", label: "PDF map: Hybrid" },
              ]}
              className="min-w-40"
            />
            <FilterSelect
              label="Rows per page"
              value={String(pageSize)}
              onChange={(v) => {
                setPageSize(Number(v));
                setPage(1);
              }}
              options={TRIP_PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} per page` }))}
              className="min-w-32"
            />
          </div>
        </div>
        {listQ.error ? (
          <ErrorBox error={listQ.error} onRetry={listQ.refetch} />
        ) : !listQ.data ? (
          <LoadingSkeleton variant="table" rows={8} />
        ) : (
          <DataTable
            caption="Trip reports"
            data={trips}
            columns={columns}
            getRowId={(r) => String(r.tripId ?? `${r.deviceId}:${r.startTime}`)}
            isLoading={listQ.refreshing}
            pageSize={pageSize}
            emptyTitle="No trips match"
            emptyDescription={[listQ.data.message && !/^(ok|success)$/i.test(listQ.data.message) ? listQ.data.message : null, listQ.data.source?.fallbackReason ? `Fallback: ${listQ.data.source.fallbackReason}` : null].filter(Boolean).join(" · ") || "No trips were found for these filters and dates. Try a wider date range or clear the filters."}
            serverPagination={{ page, total: listQ.data.total, onPageChange: setPage }}
          />
        )}
      </Panel>

      <TripReportDrawer tripId={viewing} onClose={() => setViewing(null)} onDownload={downloadPdf} downloading={viewing !== null && busy[viewing] === "pdf"} />
    </div>
  );
}

// ── Detail drawer ────────────────────────────────────────────────────────────

function TripReportDrawer({ tripId, onClose, onDownload, downloading }: { tripId: number | null; onClose: () => void; onDownload: (id: number) => void; downloading: boolean }) {
  const reportQ = useApiQuery<TripReportResult>(tripId !== null ? `reports:trip-report:${tripId}` : null, () => loadTripReport(tripId!));
  const doc = useMemo(() => (reportQ.data ? buildReportDocument(reportQ.data.data) : null), [reportQ.data]);
  return (
    <SlideOverPanel
      open={tripId !== null}
      onOpenChange={(o) => !o && onClose()}
      width="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <FileText className="size-4" aria-hidden /> Trip report {tripId ?? ""}
        </span>
      }
      description={doc ? `${doc.header.vehicle} · ${doc.header.period}` : "Loading the full report…"}
      footer={
        tripId !== null ? (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button variant="brand" onClick={() => onDownload(tripId)} disabled={downloading || !reportQ.data}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />} Download PDF
            </Button>
          </div>
        ) : null
      }
    >
      {reportQ.error ? <ErrorBox error={reportQ.error} onRetry={reportQ.refetch} /> : !doc ? <LoadingSkeleton variant="list" rows={6} /> : <ReportView doc={doc} source={reportQ.data?.source ?? null} />}
    </SlideOverPanel>
  );
}

export function ReportView({ doc, source }: { doc: ReportDocument; source: TripReportResult["source"] }) {
  return (
    <div className="space-y-6 pb-4" data-report-view="">
      <DataSourceNotice source={source} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-inner bg-surface-muted p-3 text-[12.5px]">
        {(
          [
            ["Generated", doc.header.generatedAt],
            [doc.header.labels?.id ?? "Trip ID", doc.header.tripId],
            ["Vehicle", doc.header.vehicle],
            ["Driver", doc.header.driver],
            [doc.header.labels?.period ?? "Trip period", doc.header.period],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[11px] text-ink-muted">{k}</dt>
            <dd className="font-medium break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {doc.sections.map((s) => (
        <section key={s.id} aria-labelledby={`trs-${s.id}`} className="space-y-2.5">
          <h3 id={`trs-${s.id}`} className="border-l-[3px] border-[#F56645] pl-2 text-[14px] font-bold text-[#243451]">
            {s.letter}. {s.title}
          </h3>
          {s.blocks.map((b, j) => (
            <BlockView key={j} block={b} />
          ))}
        </section>
      ))}
      <p className="text-[11px] text-ink-subtle">All times in IST (Asia/Kolkata).</p>
    </div>
  );
}

function RouteMapView({ plan, unavailable }: Extract<Block, { kind: "map" }>) {
  if (!plan) return <p className="rounded-inner bg-surface-muted px-3 py-2 text-[12px] text-ink-muted">{unavailable}</p>;
  const pins: MapPin[] = [
    { id: "start", kind: "start", lat: plan.start.lat, lon: plan.start.lon, title: "Start", glyph: "S" },
    { id: "end", kind: "end", lat: plan.end.lat, lon: plan.end.lon, title: "Destination", glyph: "E" },
    ...plan.stops.map((p, i) => ({ id: `stop-${i}`, kind: "stop" as const, lat: p.lat, lon: p.lon, title: "Stop" })),
    ...plan.incidents.map((m, i) => ({ id: `inc-${i}`, kind: "alarm" as const, lat: m.lat, lon: m.lon, title: m.title, glyph: m.label ?? "" })),
  ];
  return (
    <div className="h-[300px] overflow-hidden rounded-inner">
      <GeoMap ariaLabel="Recorded trip route" className="h-full min-h-0" routes={[{ id: "route", points: plan.points, color: "#1E5AA8" }]} pins={pins} fitPoints={plan.points} fitKey="route" showLegend={false} dataNote="Recorded GPS points from the trip report" />
    </div>
  );
}

function BlockView({ block: b }: { block: Block }) {
  if (b.kind === "map") return <RouteMapView {...b} />;
  if (b.kind === "bars")
    return (
      <div className="space-y-1.5">
        <p className="text-[12.5px] font-semibold text-ink">{b.title}</p>
        {b.items.map((it) => (
          <div key={it.label} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2 text-[12px]">
            <span className="truncate text-ink">{it.label}</span>
            <span className="h-2 rounded-full bg-[#F4F7FB]">
              {it.percent !== null ? <span className="block h-2 rounded-full bg-[#F56645]" style={{ width: `${Math.max(0, Math.min(100, it.percent))}%` }} /> : null}
            </span>
            <span className="font-medium tabular text-ink">{it.value}</span>
          </div>
        ))}
      </div>
    );
  if (b.kind === "score")
    return (
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <div className="rounded-inner bg-[#243451] px-3 py-3 text-white">
          <p className="text-[10.5px] tracking-wide text-white/70 uppercase">Safety score (server)</p>
          <p className="text-2xl font-bold">{b.score === DASH ? "Not reported" : b.score}</p>
          <p className="text-[12px] font-semibold text-[#F56645]">{[b.grade !== DASH ? `Grade ${b.grade}` : null, b.rating !== DASH ? b.rating : null].filter(Boolean).join(" · ") || "Grade not reported"}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {b.items.map((c) => (
            <div key={c.label} className="rounded-inner bg-[#F4F7FB] px-3 py-2">
              <p className="text-[10.5px] font-semibold tracking-wide text-ink-muted uppercase">{c.label}</p>
              <p className="text-[14px] font-bold text-[#243451]">{c.value}</p>
            </div>
          ))}
        </div>
      </div>
    );
  if (b.kind === "cards")
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {b.items.map((c) => (
          <div key={c.label} className="rounded-inner bg-[#F4F7FB] px-3 py-2">
            <p className="text-[10.5px] font-semibold tracking-wide text-ink-muted uppercase">{c.label}</p>
            <p className="text-[14px] font-bold break-words text-[#243451]">{c.value}</p>
            {c.sub ? <p className="text-[11px] text-ink-muted">{c.sub}</p> : null}
          </div>
        ))}
      </div>
    );
  if (b.kind === "fields")
    return (
      <dl className="grid gap-x-4 gap-y-1 text-[12.5px] sm:grid-cols-2">
        {b.rows.map(([k, v]) => (
          <div key={k} className="flex min-w-0 justify-between gap-3 border-b border-line/70 py-1">
            <dt className="shrink-0 text-ink-muted">{k}</dt>
            <dd className="min-w-0 text-right font-medium break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    );
  if (b.kind === "note") return <p className={cn("rounded-inner px-3 py-2 text-[12px]", b.tone === "warning" ? "bg-danger-soft font-medium text-ink" : "bg-surface-muted text-ink-muted")}>{b.text}</p>;
  if (b.kind === "text" && !b.text) return <p className="pt-1 text-[12.5px] font-semibold text-ink">{b.label}</p>;
  if (b.kind === "text")
    return (
      <div>
        <p className="text-[12px] font-semibold text-ink">{b.label}</p>
        <p className="text-[12px] break-words whitespace-pre-wrap text-ink-muted">{b.text}</p>
      </div>
    );
  return (
    <div className="space-y-1">
      {b.title ? <p className="text-[12.5px] font-semibold text-ink">{b.title}</p> : null}
      <div className="scrollbar-thin overflow-x-auto rounded-inner border border-line">
        <table className="w-full text-[11.5px]">
          <thead className="bg-[#243451] text-white">
            <tr>
              {b.columns.map((c) => (
                <th key={c} scope="col" className="px-2 py-1.5 text-left font-semibold whitespace-nowrap">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((row, r) => (
              <tr key={r} className="even:bg-[#F4F7FB]">
                {row.map((cell, c) => (
                  <td key={c} className="px-2 py-1 align-top break-words text-ink">
                    {typeof cell === "string" ? (
                      cell
                    ) : (
                      <a href={cell.url} target="_blank" rel="noopener noreferrer" className="font-medium text-[#F56645] underline">
                        {cellText(cell)}
                      </a>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {b.note ? <p className="text-[11px] text-ink-subtle">{b.note}</p> : null}
    </div>
  );
}
