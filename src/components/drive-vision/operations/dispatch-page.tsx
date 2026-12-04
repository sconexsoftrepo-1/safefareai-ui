"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarClock, CheckCircle2, CircleX, Navigation, Pencil, Plus, RefreshCw, Repeat2, Route as RouteIcon, ShieldQuestion, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import { describeApiError } from "@/features/drive-vision/api/errors";
import type { DispatchCheck, DispatchDto, DispatchListQuery, SwapRequestDto } from "@/features/drive-vision/api/types";
import { DISPATCH_STATUSES } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { formatDateTime, formatNumber, formatSeconds } from "@/features/drive-vision/utils/format";
import { fleetDayRange } from "@/features/drive-vision/utils/time";
import { PageHeader } from "../shared/page-header";
import { Panel } from "../shared/panel";
import { DataTable, type DataTableColumn } from "../shared/data-table";
import { FilterBar, FilterSelect, SegmentedControl } from "../shared/filter-bar";
import { EmptyState, LoadingSkeleton } from "../shared/feedback";
import { ApiErrorState } from "../shared/api-states";
import { DetailRow, SlideOverPanel } from "../shared/slide-over-panel";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { FormField } from "../shared/form-field";
import { StatusBadge } from "../shared/status-badge";
import { toast } from "../shared/toast-provider";
import { useActionGate, useCan } from "@/features/drive-vision/access/use-access";
import { TenantRequiredButton } from "../shared/tenant-required";
import { windowAround } from "./operations-model";
import { usePickers } from "./use-pickers";
import { IN_PROGRESS_MESSAGE, dispatchSwapState } from "./leave-swap-workflow";
import { JourneyWorkspace } from "./journey-workspace";
import { JourneyPanel } from "./journey-detail";
import { SegmentReviewPanel } from "./segment-review-panel";
import { arrivalTone, dispatchStatusTone, gpsTone, humanizeCode } from "./journey-model";
import { formatMeters } from "../map/route-planner";

const PAGE_SIZE = 20;
type Tab = "dispatches" | "conflicts" | "swaps" | "review";
type Window = "upcoming" | "recent" | "all" | "custom";
const WINDOWS: Record<"upcoming" | "recent", [number, number]> = { upcoming: [1, 14], recent: [14, 0] };

const time = (v?: string | null) => (v ? formatDateTime(v) : "—");

interface DispatchFilters {
  status: string;
  driverId: string;
  deviceId: string;
  shiftId: string;
  /** IST calendar days "YYYY-MM-DD" for the Dates window; sent as explicit +05:30 boundaries, [from, to). */
  fromDate: string;
  toDate: string;
}
const EMPTY_FILTERS: DispatchFilters = { status: "", driverId: "", deviceId: "", shiftId: "", fromDate: "", toDate: "" };
const filterQuery = (f: DispatchFilters): Pick<DispatchListQuery, "status" | "driverId" | "deviceId" | "shiftId"> => ({
  ...(f.status ? { status: [f.status] } : {}),
  ...(/^\d+$/.test(f.driverId) ? { driverId: Number(f.driverId) } : {}),
  ...(/^\d+$/.test(f.deviceId) ? { deviceId: Number(f.deviceId) } : {}),
  ...(/^\d+$/.test(f.shiftId) ? { shiftId: Number(f.shiftId) } : {}),
});

function Status({ value }: { value?: string }) {
  return value ? (
    <StatusBadge size="sm" tone={dispatchStatusTone(value)}>
      {humanizeCode(value)}
    </StatusBadge>
  ) : (
    <span className="text-ink-subtle">—</span>
  );
}

/** Checks from /dispatches/check, /verification or /conflicts, as the server worded them. */
export function CheckList({ checks, emptyText }: { checks: DispatchCheck[] | undefined; emptyText: string }) {
  const list = checks ?? [];
  if (list.length === 0) return <p className="text-[13px] text-ink-muted">{emptyText}</p>;
  return (
    <ul className="space-y-1.5 text-[13px]">
      {list.map((c, i) => (
        <li key={`${c.code}-${i}`} className="flex items-start gap-2">
          {c.passed ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-serious" aria-label="Failed" />}
          <span className="min-w-0">
            <span>{c.message ?? c.code ?? "Check"}</span>
            {c.code || c.severity ? <span className="ml-1 font-mono text-[10.5px] text-ink-muted">{[c.code, c.severity].filter(Boolean).join(" · ")}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Dispatch on live BFF data (dispatch-controller): list, create (after a conflict check), edit,
 * cancel, verification, conflicts in a window, swap requests with approve / reject. Nothing is
 * sent without a confirmation; statuses are shown as the server returns them.
 */
export function DispatchPage() {
  const params = useSearchParams();
  const linked = /^\d+$/.test(params.get("dispatch") ?? "") ? Number(params.get("dispatch")) : null;
  const [tab, setTab] = useState<Tab>(params.get("tab") === "swaps" ? "swaps" : params.get("tab") === "conflicts" ? "conflicts" : params.get("tab") === "review" ? "review" : "dispatches");
  const [win, setWin] = useState<Window>("upcoming");
  const [page, setPage] = useState(1);
  const [now, setNow] = useState(() => new Date());
  const [openId, setOpenId] = useState<number | null>(linked);
  const [journeyId, setJourneyId] = useState<number | null>(null);
  const [filters, setFilters] = useState<DispatchFilters>(EMPTY_FILTERS);
  const filterPickers = usePickers(tab === "dispatches");
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const createGate = useActionGate("dispatch.create");
  const canCreate = createGate.allowed;
  const [version, setVersion] = useState(0);
  const customRange = win === "custom" ? fleetDayRange(filters.fromDate, filters.toDate) : null;
  const range: { from?: string; to?: string } = win === "all" ? {} : win === "custom" ? (customRange ?? {}) : windowAround(now, ...WINDOWS[win]);
  const listQuery: DispatchListQuery = { ...range, ...filterQuery(filters), pageNumber: page, pageSize: PAGE_SIZE };
  const rangeInvalid = win === "custom" && customRange === null;
  const listQ = useApiQuery(tab === "dispatches" && !rangeInvalid ? `dispatch:list:${JSON.stringify(listQuery)}:${version}` : null, () => operationsService.listDispatches(listQuery));
  const setFilter = (patch: Partial<DispatchFilters>) => (setFilters((f) => ({ ...f, ...patch })), setPage(1));
  const changed = () => setVersion((v) => v + 1);

  const columns: DataTableColumn<DispatchDto>[] = [
    {
      id: "title",
      header: "Dispatch",
      cell: (d) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{d.title ?? `Dispatch ${d.id}`}</p>
          <p className="truncate text-xs text-ink-muted">{[d.origin, d.destination].filter(Boolean).join(" → ") || "—"}</p>
        </div>
      ),
    },
    { id: "start", header: "Scheduled", cell: (d) => <span className="whitespace-nowrap tabular">{time(d.scheduledStart)}</span> },
    { id: "driver", header: "Driver", hideBelow: "md", cell: (d) => d.driverName ?? "—" },
    { id: "vehicle", header: "Vehicle", hideBelow: "lg", cell: (d) => d.deviceName ?? d.terminalNo ?? "—" },
    { id: "shift", header: "Shift", hideBelow: "xl", cell: (d) => (typeof d.shiftId === "number" ? `#${d.shiftId}` : "—") },
    {
      id: "status",
      header: "Status",
      cell: (d) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Status value={d.status} />
          {d.arrivalStatus ? (
            <StatusBadge size="sm" tone={arrivalTone(d.arrivalStatus)}>
              Arrival {humanizeCode(d.arrivalStatus).toLowerCase()}
            </StatusBadge>
          ) : null}
          {d.pendingSwapRequestId !== undefined && d.pendingSwapRequestId !== null ? (
            <StatusBadge size="sm" tone="warning" icon={Repeat2}>
              Swap pending
            </StatusBadge>
          ) : null}
        </span>
      ),
    },
  ];

  // Create / edit opens the map-first journey workspace in place of the list (same APIs and validation as before).
  if (formMode !== null) {
    return <JourneyWorkspace key={`${formMode}:${formMode === "edit" ? openId : "new"}`} mode={formMode} dispatchId={formMode === "edit" ? openId : null} onClose={() => setFormMode(null)} onSaved={(d) => (setFormMode(null), changed(), d.id !== undefined && setOpenId(d.id))} />;
  }

  return (
    <div>
      <PageHeader
        title="Dispatch"
        description={
          tab === "dispatches"
            ? rangeInvalid
              ? "Choose a valid date range"
              : listQ.data
                ? `${formatNumber(listQ.data.total)} dispatch${listQ.data.total === 1 ? "" : "es"}`
                : listQ.error
                  ? "Couldn't load dispatches"
                  : "Loading dispatches…"
            : tab === "conflicts"
              ? "Scheduling conflicts found by the server"
              : tab === "review"
                ? "Vendor trip segments waiting for a decision"
                : "Driver swap requests"
        }
        actions={
          <>
            <Button variant="outline" onClick={() => (setNow(new Date()), changed())}>
              <RefreshCw className={listQ.refreshing ? "animate-spin" : undefined} /> Refresh
            </Button>
            {canCreate ? (
              <Button onClick={() => setFormMode("create")}>
                <Plus /> Create Journey
              </Button>
            ) : createGate.tenantBlocked ? (
              <TenantRequiredButton label="New dispatch" />
            ) : null}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label="View"
          value={tab}
          onChange={(v) => (setTab(v), setPage(1))}
          options={[
            { value: "dispatches", label: "Dispatches" },
            { value: "conflicts", label: "Conflicts" },
            { value: "swaps", label: "Swap requests" },
            { value: "review", label: "Segment review" },
          ]}
        />
        {tab === "dispatches" || tab === "conflicts" ? (
          <SegmentedControl
            label="Window"
            size="sm"
            value={win}
            onChange={(v) => (setWin(v), setPage(1))}
            options={[
              { value: "upcoming", label: "Next 14 days" },
              { value: "recent", label: "Past 14 days" },
              ...(tab === "dispatches" ? [{ value: "all" as const, label: "All" }, { value: "custom" as const, label: "Dates" }] : []),
            ]}
          />
        ) : null}
      </div>

      {tab === "dispatches" ? (
        <FilterBar className="mb-3">
          {win === "custom" ? (
            <>
              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
                From
                <Input type="date" aria-label="From date (IST)" className="h-9 w-[9.5rem]" value={filters.fromDate} onChange={(e) => setFilter({ fromDate: e.target.value })} />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
                To
                <Input type="date" aria-label="To date (IST), inclusive" className="h-9 w-[9.5rem]" value={filters.toDate} onChange={(e) => setFilter({ toDate: e.target.value })} />
              </label>
            </>
          ) : null}
          <FilterSelect label="Status" value={filters.status || "all"} onChange={(v) => setFilter({ status: v === "all" ? "" : v })} options={[{ value: "all", label: "Any status" }, ...DISPATCH_STATUSES.map((st) => ({ value: st, label: humanizeCode(st) }))]} />
          <FilterSelect label="Driver" className="max-w-52" value={filters.driverId || "all"} onChange={(v) => setFilter({ driverId: v === "all" ? "" : v })} options={[{ value: "all", label: "All drivers" }, ...filterPickers.drivers]} />
          <FilterSelect label="Vehicle" className="max-w-52" value={filters.deviceId || "all"} onChange={(v) => setFilter({ deviceId: v === "all" ? "" : v })} options={[{ value: "all", label: "All vehicles" }, ...filterPickers.devices]} />
          <Input aria-label="Shift id" placeholder="Shift #" inputMode="numeric" className="h-9 w-24" value={filters.shiftId} onChange={(e) => setFilter({ shiftId: e.target.value.replace(/[^\d]/g, "") })} />
          {JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS) ? (
            <Button variant="ghost" size="sm" onClick={() => (setFilters(EMPTY_FILTERS), setPage(1))}>
              Clear filters
            </Button>
          ) : null}
        </FilterBar>
      ) : null}
      {tab === "dispatches" ? (
        <Panel className="overflow-hidden">
          {rangeInvalid ? (
            <EmptyState icon={CalendarClock} title="Choose a date range" description="Pick a From and/or To date (IST calendar days); To must not be before From." />
          ) : listQ.error ? (
            <ApiErrorState error={listQ.error} onRetry={listQ.refetch} />
          ) : !listQ.data ? (
            <LoadingSkeleton variant="table" rows={8} />
          ) : (
            <DataTable
              caption="Dispatches"
              data={listQ.data.items}
              columns={columns}
              getRowId={(d) => String(d.id)}
              onRowClick={(d) => d.id !== undefined && setOpenId(d.id)}
              activeRowId={openId !== null ? String(openId) : null}
              isLoading={listQ.refreshing}
              pageSize={PAGE_SIZE}
              serverPagination={{ page, total: listQ.data.total, onPageChange: setPage }}
              emptyTitle="No dispatches"
              emptyDescription="The server returned no dispatches for this window."
            />
          )}
        </Panel>
      ) : tab === "conflicts" ? (
        <ConflictsPanel range={win === "all" || win === "custom" ? windowAround(now, ...WINDOWS.upcoming) : (range as { from: string; to: string })} version={version} onOpen={setOpenId} />
      ) : tab === "review" ? (
        <SegmentReviewPanel version={version} onChanged={changed} onOpenJourney={setJourneyId} />
      ) : (
        <SwapsPanel version={version} onChanged={changed} />
      )}

      <DispatchDrawer id={openId} version={version} onClose={() => setOpenId(null)} onEdit={() => setFormMode("edit")} onChanged={changed} onJourney={setJourneyId} />
      <JourneyPanel dispatchId={journeyId} mode="fleet" onClose={() => setJourneyId(null)} onChanged={changed} refreshKey={version} />
    </div>
  );
}

// ── Conflicts ───────────────────────────────────────────────────────────────

function ConflictsPanel({ range, version, onOpen }: { range: { from: string; to: string }; version: number; onOpen: (id: number) => void }) {
  const q = useApiQuery(`dispatch:conflicts:${range.from}:${version}`, () => operationsService.conflicts(range));
  return (
    <Panel>
      {q.error ? (
        <ApiErrorState error={q.error} onRetry={q.refetch} />
      ) : !q.data ? (
        <LoadingSkeleton variant="list" rows={4} />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="No conflicts" description="The server found no scheduling conflicts in this window." />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.items.map((c, i) => (
            <li key={`${c.dispatchId}-${i}`} className="px-5 py-4">
              <button type="button" className="text-left text-[13px] font-semibold hover:underline disabled:no-underline" disabled={c.dispatchId === undefined} onClick={() => c.dispatchId !== undefined && onOpen(c.dispatchId)}>
                {c.title ?? `Dispatch ${c.dispatchId}`}
              </button>
              <p className="mb-2 text-xs text-ink-muted">
                {[c.driverName, c.deviceName].filter(Boolean).join(" · ")} · {time(c.scheduledStart)} → {time(c.scheduledEnd)}
              </p>
              <CheckList checks={c.conflicts} emptyText="No details returned." />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ── Swap requests ───────────────────────────────────────────────────────────

function SwapsPanel({ version, onChanged }: { version: number; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const q = useApiQuery(`dispatch:swaps:${page}:${version}`, () => operationsService.listSwaps({ pageNumber: page, pageSize: PAGE_SIZE }));
  const [pending, setPending] = useState<{ swap: SwapRequestDto; decision: "approve" | "reject" } | null>(null);
  const canDecide = useCan("swaps.decide");
  const [note, setNote] = useState("");

  async function decide() {
    if (!pending?.swap.id) return;
    try {
      const res = await operationsService.decideSwap(pending.swap.id, pending.decision, note.trim() ? { note: note.trim() } : {});
      toast.success(pending.decision === "approve" ? "Swap approved" : "Swap rejected", { description: res.status ? `Server status: ${res.status}` : undefined });
      setNote("");
      onChanged();
    } catch (err) {
      toast.error("The server rejected the decision", { description: describeApiError(err) });
      throw err;
    }
  }

  const columns: DataTableColumn<SwapRequestDto>[] = [
    { id: "dispatch", header: "Dispatch", cell: (s) => <span className="font-medium">{s.dispatchTitle ?? `Dispatch ${s.dispatchId}`}</span> },
    { id: "drivers", header: "From → to", cell: (s) => `${s.fromDriverName ?? "—"} → ${s.toDriverName ?? "any"}` },
    { id: "when", header: "Scheduled", hideBelow: "md", cell: (s) => <span className="tabular">{time(s.scheduledStart)}</span> },
    { id: "reason", header: "Reason", hideBelow: "lg", cell: (s) => <span className="line-clamp-2 text-ink-muted">{s.reason ?? "—"}</span> },
    { id: "status", header: "Status", cell: (s) => <Status value={s.status} /> },
    {
      id: "actions",
      header: "Decision",
      align: "right",
      cell: (s) =>
        s.decidedAt ? (
          <span className="text-xs text-ink-muted">{time(s.decidedAt)}</span>
        ) : !canDecide ? (
          <span className="text-xs text-ink-muted">Pending</span>
        ) : (
          <span className="inline-flex gap-1">
            <Button size="sm" variant="outline" onClick={() => setPending({ swap: s, decision: "reject" })}>
              Reject
            </Button>
            <Button size="sm" onClick={() => setPending({ swap: s, decision: "approve" })}>
              Approve
            </Button>
          </span>
        ),
    },
  ];

  return (
    <Panel className="overflow-hidden">
      {q.error ? (
        <ApiErrorState error={q.error} onRetry={q.refetch} />
      ) : !q.data ? (
        <LoadingSkeleton variant="table" rows={5} />
      ) : (
        <DataTable
          caption="Swap requests"
          data={q.data.items}
          columns={columns}
          getRowId={(s) => String(s.id)}
          isLoading={q.refreshing}
          pageSize={PAGE_SIZE}
          serverPagination={{ page, total: q.data.total, onPageChange: setPage }}
          emptyTitle="No swap requests"
          emptyDescription="The server returned no swap requests."
        />
      )}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && (setPending(null), setNote(""))}
        tone={pending?.decision === "reject" ? "danger" : "default"}
        title={pending?.decision === "approve" ? "Approve this swap?" : "Reject this swap?"}
        description={pending ? `${pending.swap.dispatchTitle ?? `Dispatch ${pending.swap.dispatchId}`}: ${pending.swap.fromDriverName ?? "—"} → ${pending.swap.toDriverName ?? "any driver"}. The server applies the decision and any reassignment.` : undefined}
        confirmLabel={pending?.decision === "approve" ? "Approve" : "Reject"}
        confirmDisabled={note.length > 500}
        onConfirm={decide}
      >
        <FormField id="swap-note" label="Note (optional)" error={note.length > 500 ? "Use 500 characters or fewer." : undefined}>
          <Textarea id="swap-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </Panel>
  );
}

// ── Detail ──────────────────────────────────────────────────────────────────

type Pending = { kind: "cancel" } | { kind: "swap" };

function DispatchDrawer({ id, version, onClose, onEdit, onChanged, onJourney }: { id: number | null; version: number; onClose: () => void; onEdit: () => void; onChanged: () => void; onJourney: (id: number) => void }) {
  const detailQ = useApiQuery(id !== null ? `dispatch:detail:${id}:${version}` : null, () => operationsService.getDispatch(id!));
  const verifyQ = useApiQuery(id !== null ? `dispatch:verify:${id}:${version}` : null, () => operationsService.verification(id!));
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const [toDriver, setToDriver] = useState("");
  // V10: edit, cancel and swap requests all need dispatch.update.
  const canUpdate = useCan("dispatch.update");
  const pickers = usePickers(pending?.kind === "swap");
  const d = detailQ.data;
  const swapState = d ? dispatchSwapState(d) : null;

  async function run() {
    if (!pending || id === null) return;
    // The server refuses IN_PROGRESS reassignment (409) and a second request would duplicate the pending one.
    if (pending.kind === "swap" && swapState?.kind !== "eligible") return;
    try {
      if (pending.kind === "cancel") {
        const res = await operationsService.cancelDispatch(id, reason.trim() ? { reason: reason.trim() } : {});
        toast.success("Dispatch cancelled", { description: res.status ? `Server status: ${res.status}` : undefined });
      } else {
        const body = { ...(toDriver ? { toDriverId: Number(toDriver) } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) };
        const res = await operationsService.requestSwap(id, body);
        toast.success("Swap requested", { description: res.status ? `Server status: ${res.status}` : undefined });
      }
      setReason("");
      setToDriver("");
      onChanged();
    } catch (err) {
      toast.error("The server rejected the request", { description: describeApiError(err) });
      throw err;
    }
  }

  return (
    <>
      <SlideOverPanel
        open={id !== null}
        onOpenChange={(o) => !o && onClose()}
        title={d?.title ?? (id !== null ? `Dispatch ${id}` : "")}
        description={d ? `${time(d.scheduledStart)} → ${time(d.scheduledEnd)}` : undefined}
        footer={
          d ? (
            <div className="flex flex-wrap justify-end gap-2">
              {id !== null ? (
                <Button variant="outline" onClick={() => onJourney(id)}>
                  <RouteIcon /> Journey
                </Button>
              ) : null}
              {canUpdate ? (
                <>
              <Button variant="outline" className="text-danger" onClick={() => setPending({ kind: "cancel" })} disabled={d.status === "IN_PROGRESS" || d.status === "COMPLETED" || d.status === "CANCELLED"} title={d.status === "IN_PROGRESS" || d.status === "COMPLETED" || d.status === "CANCELLED" ? `A ${humanizeCode(d.status).toLowerCase()} dispatch can't be cancelled` : undefined}>
                <CircleX /> Cancel dispatch
              </Button>
              {swapState?.kind === "eligible" ? (
                <Button variant="outline" onClick={() => setPending({ kind: "swap" })}>
                  <Repeat2 /> Request swap
                </Button>
              ) : swapState?.kind === "in_progress" ? (
                <Button variant="outline" disabled title={IN_PROGRESS_MESSAGE} aria-describedby="dp-swap-why">
                  <Repeat2 /> Request swap
                </Button>
              ) : null}
              <Button onClick={onEdit} disabled={d.status === "IN_PROGRESS" || d.status === "COMPLETED" || d.status === "CANCELLED"} title={d.status === "IN_PROGRESS" || d.status === "COMPLETED" || d.status === "CANCELLED" ? `A ${humanizeCode(d.status).toLowerCase()} dispatch can't be edited` : undefined}>
                <Pencil /> Edit
              </Button>
                </>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {detailQ.error && !d ? (
          <ApiErrorState error={detailQ.error} onRetry={detailQ.refetch} />
        ) : !d ? (
          <LoadingSkeleton variant="list" rows={6} />
        ) : (
          <div className="space-y-5">
            <dl className="divide-y divide-line">
              <DetailRow label="Status">
                <span className="inline-flex flex-wrap items-center gap-1">
                  <Status value={d.status} />
                  {swapState?.kind === "pending" ? (
                    <StatusBadge size="sm" tone="warning">
                      Swap pending · request #{swapState.swapRequestId}
                    </StatusBadge>
                  ) : null}
                </span>
                {swapState?.kind === "in_progress" ? (
                  <p id="dp-swap-why" className="mt-1 text-xs text-ink-muted">
                    {IN_PROGRESS_MESSAGE}
                  </p>
                ) : null}
              </DetailRow>
              <DetailRow label="Driver">{d.driverName ?? "—"}</DetailRow>
              <DetailRow label="Vehicle">{d.deviceName ?? d.terminalNo ?? "—"}</DetailRow>
              <DetailRow label="Route">
                {[d.origin, d.destination].filter(Boolean).join(" → ") || "—"}
                {(d.waypoints ?? []).length ? <span className="block text-xs text-ink-muted">via {(d.waypoints ?? []).map((w, i) => w.address || `waypoint ${i + 1}`).join(" · ")}</span> : null}
              </DetailRow>
              {typeof d.estimatedDistanceM === "number" || typeof d.estimatedDurationS === "number" ? (
                <DetailRow label="Planned">
                  <span className="inline-flex items-center gap-1">
                    <Navigation className="size-3.5 text-ink-subtle" aria-hidden /> {formatMeters(d.estimatedDistanceM)}
                    {typeof d.estimatedDurationS === "number" ? ` · ${formatSeconds(d.estimatedDurationS)}` : ""}
                  </span>
                </DetailRow>
              ) : null}
              <DetailRow label="GPS · arrival">
                <span className="inline-flex flex-wrap items-center gap-1">
                  {d.gpsStatus ? (
                    <StatusBadge size="sm" tone={gpsTone(d.gpsStatus)}>
                      {humanizeCode(d.gpsStatus)}
                    </StatusBadge>
                  ) : (
                    "—"
                  )}
                  {d.arrivalStatus ? (
                    <StatusBadge size="sm" tone={arrivalTone(d.arrivalStatus)}>
                      Arrival {humanizeCode(d.arrivalStatus).toLowerCase()}
                    </StatusBadge>
                  ) : null}
                </span>
                {d.arrivalDetectedAt ? <span className="block text-xs text-ink-muted">Detected {time(d.arrivalDetectedAt)}{d.arrivalRespondedAt ? ` · answered ${time(d.arrivalRespondedAt)}` : ""}</span> : null}
              </DetailRow>
              <DetailRow label="Start (driver · GPS)">
                {time(d.driverStartedAt)} · {time(d.systemStartedAt)}
                {d.startMethod ? <span className="text-xs text-ink-muted"> · {humanizeCode(d.startMethod).toLowerCase()}</span> : null}
              </DetailRow>
              <DetailRow label="Completion (driver · GPS)">
                {time(d.driverCompletedAt)} · {time(d.systemCompletedAt)}
                {d.completionMethod ? <span className="text-xs text-ink-muted"> · {humanizeCode(d.completionMethod).toLowerCase()}</span> : null}
              </DetailRow>
              {typeof d.shiftId === "number" ? <DetailRow label="Shift">#{d.shiftId}</DetailRow> : null}
              <DetailRow label="Reporting time">{time(d.reportingTime)}</DetailRow>
              {d.instructions ? <DetailRow label="Instructions">{d.instructions}</DetailRow> : null}
              {d.routeNotes ? <DetailRow label="Route notes">{d.routeNotes}</DetailRow> : null}
              <DetailRow label="Responded · started · completed">
                {time(d.respondedAt)} · {time(d.startedAt)} · {time(d.completedAt)}
              </DetailRow>
              {d.declineReason ? <DetailRow label="Declined">{d.declineReason}</DetailRow> : null}
              {d.cancelReason ? <DetailRow label="Cancelled">{d.cancelReason}</DetailRow> : null}
            </dl>
            <section aria-labelledby="dp-verify">
              <h3 id="dp-verify" className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold">
                <ShieldQuestion className="size-4 text-brand" aria-hidden /> Verification
                {verifyQ.data ? (
                  <StatusBadge size="sm" tone={verifyQ.data.ready ? "success" : "warning"}>
                    {verifyQ.data.ready ? "Ready" : "Not ready"}
                  </StatusBadge>
                ) : null}
              </h3>
              {verifyQ.error ? <ApiErrorState error={verifyQ.error} onRetry={verifyQ.refetch} compact /> : !verifyQ.data ? <LoadingSkeleton variant="list" rows={2} /> : <CheckList checks={verifyQ.data.checks} emptyText="The server returned no verification checks." />}
            </section>
          </div>
        )}
      </SlideOverPanel>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && (setPending(null), setReason(""), setToDriver(""))}
        tone={pending?.kind === "cancel" ? "danger" : "default"}
        title={pending?.kind === "cancel" ? "Cancel this dispatch?" : "Request a driver swap"}
        description={pending?.kind === "cancel" ? "The server cancels the dispatch and notifies whoever it notifies. This can't be undone from here." : "Creates a swap request for approval. Leave the driver blank to let the approver choose."}
        confirmLabel={pending?.kind === "cancel" ? "Cancel dispatch" : "Request swap"}
        confirmDisabled={reason.length > 500}
        onConfirm={run}
      >
        <div className="space-y-3">
          {pending?.kind === "swap" ? (
            <FormField id="dp-to" label="Swap to driver (optional)">
              <Select value={toDriver || "none"} onValueChange={(v) => setToDriver(v === "none" ? "" : v)}>
                <SelectTrigger id="dp-to" className="w-full">
                  <SelectValue placeholder={pickers.loading ? "Loading drivers…" : "Any driver"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Any driver</SelectItem>
                  {pickers.drivers
                    .filter((o) => o.value !== String(d?.driverId))
                    .map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </FormField>
          ) : null}
          <FormField id="dp-reason" label="Reason (optional)" error={reason.length > 500 ? "Use 500 characters or fewer." : undefined}>
            <Textarea id="dp-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
        </div>
      </ConfirmDialog>
    </>
  );
}
