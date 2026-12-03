"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Download, Eye, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loadMasterTripReport, masterTripReportService, type MasterTripListResult, type MasterTripReportResult } from "@/features/drive-vision/api/trip-report-service";
import type { MasterTripListQuery, MasterTripRow } from "@/features/drive-vision/api/types-journey";
import { DISPATCH_STATUSES, START_COMPLETION_METHODS } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { fleetDayRange, fleetToday, nextFleetDay } from "@/features/drive-vision/utils/time";
import { DataSourceNotice } from "../shared/api-states";
import { DataTable, type DataTableColumn } from "../shared/data-table";
import { FilterBar, FilterSelect } from "../shared/filter-bar";
import { LoadingSkeleton } from "../shared/feedback";
import { Panel } from "../shared/panel";
import { SlideOverPanel } from "../shared/slide-over-panel";
import { StatusBadge } from "../shared/status-badge";
import { toast } from "../shared/toast-provider";
import { usePickers } from "../operations/use-pickers";
import { dispatchStatusTone, gpsTone, humanizeCode } from "../operations/journey-model";
import { buildMasterTripReportDocument, masterTripReportFileName } from "./master-trip-report";
import { ErrorBox, ReportView } from "./trip-reports-panel";
import { DASH, formatTripReportTimestamp, isNum } from "./trip-reports-model";

const PAGE_SIZE = 20;
const ts = (v: string | null | undefined) => (v ? formatTripReportTimestamp(v) : DASH);

interface MasterFilters {
  /** IST calendar days (inclusive), sent as explicit +05:30 boundaries [from, to). */
  fromDate: string;
  toDate: string;
  driverId: string;
  deviceId: string;
  status: string;
  startMethod: string;
  completionMethod: string;
}

/** Last 7 IST calendar days, today included. */
function defaultFilters(now: Date): MasterFilters {
  const today = fleetToday(now);
  let from = today;
  for (let i = 0; i < 6; i++) from = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return { fromDate: from, toDate: today, driverId: "", deviceId: "", status: "", startMethod: "", completionMethod: "" };
}

/** Pure: the list query for the applied filters, or null when the date range is invalid. */
export function masterTripListQuery(f: MasterFilters, pageNumber: number): MasterTripListQuery | null {
  const range = fleetDayRange(f.fromDate, f.toDate);
  if (!range) return null;
  return {
    ...range,
    ...(/^\d+$/.test(f.driverId) ? { driverId: Number(f.driverId) } : {}),
    ...(/^\d+$/.test(f.deviceId) ? { deviceId: Number(f.deviceId) } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.startMethod ? { startMethod: f.startMethod } : {}),
    ...(f.completionMethod ? { completionMethod: f.completionMethod } : {}),
    pageNumber,
    pageSize: PAGE_SIZE,
  };
}

/**
 * Master Trip Reports tab (report.read): one row per dispatch, GET /reports/master-trips with server filtering and
 * paging; the full report (GET /reports/master-trips/{id}) opens in the shared report view and downloads with the
 * shared PDF generator. The existing per-trip Trip Reports tab is unchanged.
 */
export function MasterTripReportsPanel() {
  const [now] = useState(() => new Date());
  const [filters, setFilters] = useState<MasterFilters>(() => defaultFilters(now));
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<number | null>(null);
  const [downloading, setDownloading] = useState<number | null>(null);
  const busy = useRef(new Set<number>());
  const pickers = usePickers(true);
  const query = masterTripListQuery(filters, page);
  const listQ = useApiQuery<MasterTripListResult>(query ? `reports:master-trips:${JSON.stringify(query)}` : null, () => masterTripReportService.list(query!));
  const set = (patch: Partial<MasterFilters>) => (setFilters((f) => ({ ...f, ...patch })), setPage(1));

  const download = useCallback(async (id: number) => {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    setDownloading(id);
    try {
      const { data } = await loadMasterTripReport(id);
      const { downloadReportDocumentPdf } = await import("./trip-report-pdf");
      const result = await downloadReportDocumentPdf(buildMasterTripReportDocument(data), masterTripReportFileName(data, id));
      if (result.map === "not-included") toast.warning(`Downloaded ${result.name} without the route map`, { description: result.mapMessage ?? undefined });
      else toast.success(`Downloaded ${result.name}`);
    } catch (error) {
      toast.error("Couldn't download the master trip report", { description: error instanceof Error ? error.message : undefined });
    } finally {
      busy.current.delete(id);
      setDownloading(null);
    }
  }, []);

  const columns: DataTableColumn<MasterTripRow>[] = [
    { id: "id", header: "Master Trip", cell: (r) => <span className="font-mono text-[12px] tabular">{isNum(r.masterTripId) ? r.masterTripId : DASH}</span> },
    {
      id: "title",
      header: "Title",
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{r.title ?? DASH}</p>
          <p className="truncate text-xs text-ink-muted">{[r.origin, r.destination].filter(Boolean).join(" → ") || DASH}</p>
        </div>
      ),
    },
    { id: "vehicle", header: "Vehicle", hideBelow: "md", cell: (r) => r.deviceName ?? (isNum(r.deviceId) ? `Device ${r.deviceId}` : DASH) },
    { id: "driver", header: "Driver", hideBelow: "md", cell: (r) => r.driverName ?? DASH },
    { id: "scheduled", header: "Scheduled", hideBelow: "lg", cell: (r) => <span className="text-xs whitespace-nowrap tabular">{ts(r.scheduledStart)} → {ts(r.scheduledEnd)}</span> },
    {
      id: "actual",
      header: "Actual",
      hideBelow: "lg",
      cell: (r) => (
        <span className="text-xs whitespace-nowrap tabular">
          {ts(r.startedAt)} → {r.completedAt ? ts(r.completedAt) : "—"}
          {r.startMethod || r.completionMethod ? <span className="block text-[11px] text-ink-muted">{[r.startMethod && `start ${humanizeCode(r.startMethod).toLowerCase()}`, r.completionMethod && `end ${humanizeCode(r.completionMethod).toLowerCase()}`].filter(Boolean).join(" · ")}</span> : null}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <span className="inline-flex flex-wrap gap-1">
          {r.status ? (
            <StatusBadge size="sm" tone={dispatchStatusTone(r.status)}>
              {humanizeCode(r.status)}
            </StatusBadge>
          ) : null}
          {r.gpsStatus ? (
            <StatusBadge size="sm" tone={gpsTone(r.gpsStatus)}>
              GPS {humanizeCode(r.gpsStatus).toLowerCase()}
            </StatusBadge>
          ) : null}
        </span>
      ),
    },
    { id: "gps", header: "GPS trips", align: "right", hideBelow: "xl", cell: (r) => (isNum(r.gpsTripCount) ? r.gpsTripCount : DASH) },
    {
      id: "actions",
      header: "Report",
      align: "right",
      cell: (r) =>
        isNum(r.masterTripId) ? (
          <span className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" variant="outline" onClick={() => setViewing(r.masterTripId!)}>
              <Eye /> View
            </Button>
            <Button size="sm" variant="ghost" aria-label={`Download master trip ${r.masterTripId} PDF`} onClick={() => void download(r.masterTripId!)} disabled={downloading === r.masterTripId}>
              {downloading === r.masterTripId ? <Loader2 className="animate-spin" /> : <Download />}
            </Button>
          </span>
        ) : null,
    },
  ];

  const opt = (values: readonly string[], any: string) => [{ value: "all", label: any }, ...values.map((v) => ({ value: v, label: humanizeCode(v) }))];

  return (
    <div className="space-y-3">
      <FilterBar>
        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          From
          <Input type="date" aria-label="From date (IST)" className="h-9 w-[9.5rem]" value={filters.fromDate} max={filters.toDate || undefined} onChange={(e) => set({ fromDate: e.target.value })} />
        </label>
        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          To
          <Input type="date" aria-label="To date (IST), inclusive" className="h-9 w-[9.5rem]" value={filters.toDate} min={filters.fromDate || undefined} onChange={(e) => set({ toDate: e.target.value })} />
        </label>
        <FilterSelect label="Driver" className="max-w-48" value={filters.driverId || "all"} onChange={(v) => set({ driverId: v === "all" ? "" : v })} options={[{ value: "all", label: "All drivers" }, ...pickers.drivers]} />
        <FilterSelect label="Vehicle" className="max-w-48" value={filters.deviceId || "all"} onChange={(v) => set({ deviceId: v === "all" ? "" : v })} options={[{ value: "all", label: "All vehicles" }, ...pickers.devices]} />
        <FilterSelect label="Status" value={filters.status || "all"} onChange={(v) => set({ status: v === "all" ? "" : v })} options={opt(DISPATCH_STATUSES, "Any status")} />
        <FilterSelect label="Start method" value={filters.startMethod || "all"} onChange={(v) => set({ startMethod: v === "all" ? "" : v })} options={opt(START_COMPLETION_METHODS, "Any start")} />
        <FilterSelect label="Completion method" value={filters.completionMethod || "all"} onChange={(v) => set({ completionMethod: v === "all" ? "" : v })} options={opt(START_COMPLETION_METHODS, "Any completion")} />
      </FilterBar>
      <p className="px-1 text-[11.5px] text-ink-muted">
        A master trip is one dispatch, reported from GPS departure to GPS arrival (driver times when GPS has none). Dates are IST calendar days{filters.toDate ? `; “To” includes ${filters.toDate} (sent as before ${nextFleetDay(filters.toDate) ?? "the next day"})` : ""}.
      </p>
      <DataSourceNotice source={listQ.data?.source} />
      <Panel className="overflow-hidden">
        {!query ? (
          <p className="px-6 py-10 text-center text-[13px] text-ink-muted">Choose valid dates: “To” must not be before “From”.</p>
        ) : listQ.error ? (
          <ErrorBox error={listQ.error} onRetry={listQ.refetch} />
        ) : !listQ.data ? (
          <LoadingSkeleton variant="table" rows={8} />
        ) : (
          <DataTable
            caption="Master trips"
            data={listQ.data.rows}
            columns={columns}
            getRowId={(r) => String(r.masterTripId)}
            onRowClick={(r) => isNum(r.masterTripId) && setViewing(r.masterTripId)}
            activeRowId={viewing !== null ? String(viewing) : null}
            isLoading={listQ.refreshing}
            pageSize={PAGE_SIZE}
            serverPagination={{ page, total: listQ.data.total, onPageChange: setPage }}
            emptyTitle="No master trips"
            emptyDescription="The server returned no master trips for these filters."
          />
        )}
      </Panel>
      <MasterTripDrawer id={viewing} onClose={() => setViewing(null)} onDownload={(id) => void download(id)} downloading={downloading === viewing} />
    </div>
  );
}

function MasterTripDrawer({ id, onClose, onDownload, downloading }: { id: number | null; onClose: () => void; onDownload: (id: number) => void; downloading: boolean }) {
  const q = useApiQuery<MasterTripReportResult>(id !== null ? `reports:master-trip:${id}` : null, () => loadMasterTripReport(id!));
  const doc = useMemo(() => (q.data ? buildMasterTripReportDocument(q.data.data) : null), [q.data]);
  return (
    <SlideOverPanel
      open={id !== null}
      onOpenChange={(o) => !o && onClose()}
      width="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <FileText className="size-4" aria-hidden /> Master trip report {id ?? ""}
        </span>
      }
      description={doc ? `${doc.header.vehicle} · ${doc.header.period}` : "Loading the full report…"}
      footer={
        id !== null ? (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button variant="brand" onClick={() => onDownload(id)} disabled={downloading || !q.data}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />} Download PDF
            </Button>
          </div>
        ) : null
      }
    >
      {q.error ? <ErrorBox error={q.error} onRetry={q.refetch} /> : !doc ? <LoadingSkeleton variant="list" rows={6} /> : <ReportView doc={doc} source={q.data?.source ?? null} />}
    </SlideOverPanel>
  );
}
