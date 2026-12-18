"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BriefcaseBusiness,
  Eye,
  EyeOff,
  History,
  IdCard,
  KeyRound,
  Link2Off,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Truck,
  UserRound,
  Check,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import { insightService } from "@/features/drive-vision/api/insight-service";
import { vehicleRegistryService } from "@/features/drive-vision/api/vehicle-registry-service";
import { describeApiError } from "@/features/drive-vision/api/errors";
import type { AssignmentDto, DriverDto, DriverRow } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { formatDate, formatDateTime, formatKm, formatNumber, initials } from "@/features/drive-vision/utils/format";
import { cn } from "@/lib/utils";
import { SeverityBadge } from "../shared/severity-badge";
import { PageHeader } from "../shared/page-header";
import { Panel } from "../shared/panel";
import { DataTable, type DataTableColumn } from "../shared/data-table";
import { FilterBar, FilterSelect, SearchInput, SegmentedControl } from "../shared/filter-bar";
import { DateRangePicker } from "../shared/date-range-picker";
import { dayRangeQuery, dayRangeText, type DayRangeValue } from "@/features/drive-vision/utils/time";
import { LoadingSkeleton } from "../shared/feedback";
import { ApiErrorState } from "../shared/api-states";
import { DetailRow, SlideOverPanel } from "../shared/slide-over-panel";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { FormField, fieldA11y } from "../shared/form-field";
import { StatusBadge } from "../shared/status-badge";
import { toast } from "../shared/toast-provider";
import { useAccess, useActionGate, useCan } from "@/features/drive-vision/access/use-access";
import { canViewWidget, dataScope, vehicleDetailHref } from "@/features/drive-vision/access/access-policy";
import { TenantRequiredButton } from "../shared/tenant-required";
import type { Errors } from "../settings/settings-model";
import { dateToIstInput } from "../trips/track-model";
import {
  CREATE_CONTEXT,
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  DRIVER_MAX,
  EMPTY_ASSIGN_FORM,
  EMPTY_DRIVER_FORM,
  LICENCE_META,
  PASSWORD_MAX,
  activeAssignments,
  assignRequestBody,
  canBeAssigned,
  contactRequired,
  daysRemainingText,
  deactivates,
  driverErrorMessage,
  driverFieldErrors,
  driverFormFrom,
  driverRequestBody,
  editContext,
  endRequestBody,
  filterExpiries,
  hasLogin,
  newAssignForm,
  passwordRules,
  reviewAssignment,
  sendsLoginPrefs,
  validateAssignForm,
  validateDriverForm,
  validateEndAt,
  vehicleChoicesFrom,
  type AssignForm,
  type DriverField,
  type DriverForm,
  type DriverFormContext,
  type DriverTextField,
  type ExpiryFilter,
} from "./drivers-model";

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 350;
type Tab = "drivers" | "licences";
type FormTarget = { mode: "create" } | { mode: "edit"; id: number };

const errorText = (err: unknown) => driverErrorMessage(err, describeApiError);

function LicenceBadge({ driver, showDate = true }: { driver: DriverDto; showDate?: boolean }) {
  const status = driver.licence?.status;
  if (!status) return <span className="text-ink-subtle">—</span>;
  const meta = LICENCE_META[status] ?? { label: status, tone: "neutral" as const };
  const days = driver.licence?.daysToExpiry;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <StatusBadge size="sm" tone={meta.tone}>
        {meta.label}
      </StatusBadge>
      {typeof days === "number" && status !== "MISSING" ? (
        <span className="text-xs text-ink-muted tabular" title={driver.licence?.expiresOn ? `Expires ${formatDate(driver.licence.expiresOn)}` : undefined}>
          {days < 0 ? daysRemainingText(days) : days === 0 ? "expires today" : `${daysRemainingText(days)} left`}
        </span>
      ) : showDate && driver.licence?.expiresOn ? (
        <span className="text-xs text-ink-muted tabular">{formatDate(driver.licence.expiresOn)}</span>
      ) : null}
    </span>
  );
}

function DriverStatusBadge({ status }: { status?: string }) {
  if (!status) return <span className="text-ink-subtle">—</span>;
  return (
    <StatusBadge size="sm" tone={status === "ACTIVE" ? "success" : "neutral"}>
      {status === "ACTIVE" ? "Active" : status === "INACTIVE" ? "Inactive" : status}
    </StatusBadge>
  );
}

/** userId set → the driver can sign in to the Driver App. */
function LoginBadge({ driver }: { driver: Pick<DriverDto, "userId"> }) {
  return hasLogin(driver) ? (
    <StatusBadge size="sm" tone="info">
      Login enabled
    </StatusBadge>
  ) : (
    <StatusBadge size="sm" tone="neutral">
      No login
    </StatusBadge>
  );
}

const vehicleOf = (a?: AssignmentDto | null) => (a ? a.deviceName || a.terminalNo || (a.deviceId !== undefined ? `Device ${a.deviceId}` : "—") : null);

/**
 * Drivers on live BFF data (driver-controller): GET /drivers (server-paged, keyword/status),
 * /drivers/{id}, /drivers/licence-expiries, /drivers/{id}/assignments, and the driver's
 * safety score/events (safety-controller). Writes — create (with the driver's app login), edit,
 * delete, assign a vehicle, end an assignment — are each confirmed and reported only after the
 * server answers. Actions follow GET /me/permissions (driver.read / create / update / delete).
 */
export function DriversPage() {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get("licence") ? "licences" : "drivers");
  const createGate = useActionGate("drivers.create");
  const canCreate = createGate.allowed;
  const canUpdate = useCan("drivers.update");
  const canDelete = useCan("drivers.delete");
  const [searchInput, setSearchInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<"all" | "ACTIVE" | "INACTIVE">("all");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(() => {
    const raw = params.get("driver");
    return raw && /^\d+$/.test(raw) ? Number(raw) : null;
  });
  const [form, setForm] = useState<FormTarget | null>(null);
  // Bumped on every form open (so edit always re-reads the driver) and after every write (drawer reloads).
  const [formSession, setFormSession] = useState(0);
  const [revision, setRevision] = useState(0);
  const [deleting, setDeleting] = useState<DriverDto | null>(null);
  const [withinDays, setWithinDays] = useState<"30" | "60" | "90">("30");
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>("all");

  useEffect(() => {
    const next = searchInput.trim();
    if (next === keyword) return;
    const timer = setTimeout(() => {
      setKeyword(next);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput, keyword]);

  const listQ = useApiQuery(tab === "drivers" ? `drivers:list:${keyword}:${status}:${page}` : null, () =>
    operationsService.listDrivers({ keyword: keyword || undefined, status: status === "all" ? undefined : status, pageNumber: page, pageSize: PAGE_SIZE })
  );
  const expiryQ = useApiQuery(tab === "licences" ? `drivers:licence-expiries:${withinDays}` : null, () => operationsService.licenceExpiries(Number(withinDays)));
  const expiryRows = useMemo(() => filterExpiries(expiryQ.data?.items ?? [], expiryFilter), [expiryQ.data, expiryFilter]);
  const filtered = keyword !== "" || status !== "all";
  // Safe-Fare Admin in all-tenants mode: rows of every tenant — show which tenant (V10 tenant columns).
  const allTenants = dataScope(useAccess()) === "all-tenants";

  const openForm = (target: FormTarget) => {
    setFormSession((n) => n + 1);
    setForm(target);
  };
  const afterWrite = () => {
    setRevision((n) => n + 1);
    listQ.refetch();
    expiryQ.refetch();
  };

  const nameCell = (d: DriverRow) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-sunken text-[11px] font-semibold text-ink-muted" aria-hidden>
        {initials(d.name ?? "?")}
      </span>
      <div className="min-w-0">
        <p className="truncate font-medium">{d.name ?? `Driver ${d.id}`}</p>
        {allTenants ? <p className="truncate text-xs text-ink-muted">{d.tenantName ?? (d.tenantId !== undefined ? `Tenant ${d.tenantId}` : "—")}</p> : null}
      </div>
    </div>
  );

  const actionsCell = (d: DriverRow) => (
    // Buttons inside a clickable row: keep their clicks and key presses from also opening the row.
    <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Button variant="ghost" size="icon-sm" aria-label={`View ${d.name ?? "driver"}`} title="View" onClick={() => d.id !== undefined && setOpenId(d.id)}>
        <Eye />
      </Button>
      {canUpdate ? (
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${d.name ?? "driver"}`} title="Edit" onClick={() => d.id !== undefined && openForm({ mode: "edit", id: d.id })}>
          <Pencil />
        </Button>
      ) : null}
      {canDelete ? (
        <Button variant="ghost" size="icon-sm" className="text-danger" aria-label={`Delete ${d.name ?? "driver"}`} title="Delete" onClick={() => setDeleting(d)}>
          <Trash2 />
        </Button>
      ) : null}
    </div>
  );

  const columns: DataTableColumn<DriverRow>[] = [
    { id: "name", header: "Driver name", cell: nameCell },
    { id: "id", header: "Driver ID", hideBelow: "lg", cell: (d) => <span className="font-mono text-xs text-ink-muted">{d.id ?? "—"}</span> },
    { id: "phone", header: "Phone", hideBelow: "lg", cell: (d) => <span className="whitespace-nowrap">{d.phone ?? "—"}</span> },
    { id: "email", header: "Email", hideBelow: "xl", cell: (d) => <span className="block max-w-48 truncate">{d.email ?? "—"}</span> },
    { id: "login", header: "Login", hideBelow: "md", cell: (d) => <LoginBadge driver={d} /> },
    { id: "licenceNo", header: "Licence no.", hideBelow: "xl", cell: (d) => <span className="font-mono text-xs">{d.licence?.number ?? "—"}</span> },
    { id: "licence", header: "Licence status", cell: (d) => <LicenceBadge driver={d} showDate={false} /> },
    {
      id: "vehicle",
      header: "Assigned vehicle",
      hideBelow: "md",
      cell: (d) => (d.currentAssignment ? <span className="block max-w-40 truncate">{vehicleOf(d.currentAssignment)}</span> : <span className="text-ink-subtle">Unassigned</span>),
    },
    { id: "status", header: "Status", cell: (d) => <DriverStatusBadge status={d.status} /> },
    { id: "actions", header: "Actions", align: "right", cell: actionsCell },
  ];

  const expiryColumns: DataTableColumn<DriverRow>[] = [
    { id: "name", header: "Driver name", cell: nameCell },
    { id: "licenceNo", header: "Licence no.", hideBelow: "md", cell: (d) => <span className="font-mono text-xs">{d.licence?.number ?? "—"}</span> },
    { id: "expiresOn", header: "Expires on", cell: (d) => <span className="tabular">{d.licence?.expiresOn ? formatDate(d.licence.expiresOn) : "—"}</span> },
    {
      id: "days",
      header: "Days remaining",
      cell: (d) => {
        const days = d.licence?.daysToExpiry;
        return <span className={cn("tabular", typeof days === "number" && days < 0 && "font-medium text-danger")}>{daysRemainingText(days)}</span>;
      },
    },
    { id: "licence", header: "Licence status", cell: (d) => <LicenceBadge driver={d} showDate={false} /> },
    { id: "status", header: "Driver status", hideBelow: "lg", cell: (d) => <DriverStatusBadge status={d.status} /> },
  ];

  const activeQ = tab === "drivers" ? listQ : expiryQ;

  return (
    <div>
      <PageHeader
        title="Drivers"
        description={
          tab === "drivers"
            ? listQ.data
              ? `${formatNumber(listQ.data.total)} driver${listQ.data.total === 1 ? "" : "s"}${filtered ? " · filtered" : ""}`
              : listQ.error
                ? "Couldn't load drivers"
                : "Loading drivers…"
            : "Licences the server reports as expiring or expired"
        }
        actions={
          <>
            <Button variant="outline" onClick={activeQ.refetch} disabled={activeQ.loading}>
              <RefreshCw className={activeQ.refreshing ? "animate-spin" : undefined} /> Refresh
            </Button>
            {canCreate ? (
              <Button onClick={() => openForm({ mode: "create" })}>
                <Plus /> Add driver
              </Button>
            ) : createGate.tenantBlocked ? (
              <TenantRequiredButton label="Add driver" />
            ) : null}
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label="View"
          value={tab}
          onChange={setTab}
          options={[
            { value: "drivers", label: "Drivers" },
            { value: "licences", label: "Licence expiries" },
          ]}
        />
        {tab === "drivers" ? (
          <FilterBar className="max-sm:w-full">
            <SearchInput label="Search drivers" value={searchInput} onChange={setSearchInput} placeholder="Name, phone, email, licence, IC card" className="w-full max-sm:basis-full sm:w-72" />
            <FilterSelect
              label="Status"
              className="max-sm:flex-1"
              value={status}
              onChange={(v: "all" | "ACTIVE" | "INACTIVE") => (setStatus(v), setPage(1))}
              options={[
                { value: "all", label: "Any status" },
                { value: "ACTIVE", label: "Active" },
                { value: "INACTIVE", label: "Inactive" },
              ]}
            />
          </FilterBar>
        ) : (
          <FilterBar className="max-sm:w-full">
            <FilterSelect
              label="Show"
              className="max-sm:flex-1"
              value={expiryFilter}
              onChange={setExpiryFilter}
              options={[
                { value: "all", label: "Expiring and expired" },
                { value: "upcoming", label: "Upcoming only" },
                { value: "expired", label: "Expired only" },
              ]}
            />
            <FilterSelect
              label="Window"
              className="max-sm:flex-1"
              value={withinDays}
              onChange={setWithinDays}
              options={[
                { value: "30", label: "Within 30 days" },
                { value: "60", label: "Within 60 days" },
                { value: "90", label: "Within 90 days" },
              ]}
            />
          </FilterBar>
        )}
      </div>

      <Panel className="overflow-hidden">
        {tab === "drivers" ? (
          listQ.error ? (
            <ApiErrorState error={listQ.error} onRetry={listQ.refetch} />
          ) : !listQ.data ? (
            <LoadingSkeleton variant="table" rows={8} />
          ) : (
            <DataTable
              caption="Drivers"
              data={listQ.data.items}
              columns={columns}
              getRowId={(d) => String(d.id)}
              onRowClick={(d) => d.id !== undefined && setOpenId(d.id)}
              activeRowId={openId !== null ? String(openId) : null}
              isLoading={listQ.refreshing}
              pageSize={PAGE_SIZE}
              serverPagination={{ page, total: listQ.data.total, onPageChange: setPage }}
              emptyTitle="No drivers"
              emptyDescription={filtered ? "No drivers match this search or status." : canCreate ? "No driver records yet. Add one to get started." : "No driver records yet."}
            />
          )
        ) : expiryQ.error ? (
          <ApiErrorState error={expiryQ.error} onRetry={expiryQ.refetch} />
        ) : !expiryQ.data ? (
          <LoadingSkeleton variant="table" rows={6} />
        ) : (
          <DataTable
            caption="Licence expiries"
            data={expiryRows}
            columns={expiryColumns}
            getRowId={(d) => String(d.id)}
            onRowClick={(d) => d.id !== undefined && setOpenId(d.id)}
            activeRowId={openId !== null ? String(openId) : null}
            isLoading={expiryQ.refreshing}
            pageSize={PAGE_SIZE}
            emptyTitle={expiryFilter === "expired" ? "No expired licences" : "No licences expiring"}
            emptyDescription={
              expiryFilter === "expired" ? `The server reports no expired licences in this ${withinDays}-day view.` : `The server reports no licences expiring within ${withinDays} days.`
            }
          />
        )}
      </Panel>

      <DriverDrawer
        id={openId}
        revision={revision}
        canUpdate={canUpdate}
        canDelete={canDelete}
        onClose={() => setOpenId(null)}
        onEdit={(id) => openForm({ mode: "edit", id })}
        onDelete={setDeleting}
        onChanged={afterWrite}
      />
      {/* Keyed by session: every opening starts from a clean form, so no typed password survives a close. */}
      <DriverFormPanel
        key={formSession}
        target={form}
        session={formSession}
        onClose={() => setForm(null)}
        onSaved={(d) => {
          setForm(null);
          afterWrite();
          if (d.id !== undefined) setOpenId(d.id);
        }}
      />
      <DeleteDriverDialog
        driver={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(id) => {
          setDeleting(null);
          if (openId === id) setOpenId(null);
          afterWrite();
        }}
      />
    </div>
  );
}

// ── Delete ──────────────────────────────────────────────────────────────────

function DeleteDriverDialog({ driver, onClose, onDeleted }: { driver: DriverDto | null; onClose: () => void; onDeleted: (id: number) => void }) {
  const [failure, setFailure] = useState<string | null>(null);

  async function run() {
    if (driver?.id === undefined) return;
    setFailure(null);
    try {
      await operationsService.deleteDriver(driver.id);
      toast.success(`${driver.name ?? "Driver"} deleted`);
      onDeleted(driver.id);
    } catch (err) {
      const message = errorText(err);
      setFailure(message);
      toast.error("Couldn't delete the driver", { description: message });
      // Stay open so the message can be read; Cancel closes.
      throw err;
    }
  }

  return (
    <ConfirmDialog
      open={driver !== null}
      onOpenChange={(o) => !o && (setFailure(null), onClose())}
      title={`Delete ${driver?.name ?? "this driver"}?`}
      description="Removes the driver record. Their Driver App login is kept by the server and isn't deleted. A driver with open dispatches can't be deleted."
      confirmLabel="Delete driver"
      onConfirm={run}
    >
      {failure ? (
        <p className="rounded-inner bg-danger/10 p-2.5 text-[13px] text-danger" role="alert">
          {failure}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

// ── Detail + assignments ────────────────────────────────────────────────────

type Pending = { kind: "assign" } | { kind: "end"; assignment: AssignmentDto };

function Section({ id, icon: Icon, title, action, children }: { id: string; icon: typeof UserRound; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 id={id} className="flex items-center gap-1.5 text-[13px] font-semibold">
          <Icon className="size-4 text-brand" aria-hidden /> {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

const genderText = (g?: string) => (g === "M" ? "Male" : g === "F" ? "Female" : g === "U" ? "Unspecified" : (g ?? "—"));

function DriverDrawer({
  id,
  revision,
  canUpdate,
  canDelete,
  onClose,
  onEdit,
  onDelete,
  onChanged,
}: {
  id: number | null;
  revision: number;
  canUpdate: boolean;
  canDelete: boolean;
  onClose: () => void;
  onEdit: (id: number) => void;
  onDelete: (d: DriverDto) => void;
  onChanged: () => void;
}) {
  const [version, setVersion] = useState(0);
  const rev = `${revision}:${version}`;
  const detailQ = useApiQuery(id !== null ? `drivers:detail:${id}:${rev}` : null, () => operationsService.getDriver(id!));
  const assignQ = useApiQuery(id !== null ? `drivers:assignments:${id}:${rev}` : null, () => operationsService.driverAssignments(id!));
  // Safety score and events share one range: [start of From day, start of the day after To day), IST.
  const [scoreRange, setScoreRange] = useState<DayRangeValue>({ preset: "30d" });
  const [scoreNow] = useState(() => new Date());
  const scoreWindow = dayRangeQuery(scoreRange, scoreNow);
  const safetyAllowed = canViewWidget(useAccess(), "drivers.safety");
  const scoreQ = useApiQuery(id !== null && safetyAllowed ? `drivers:score:${id}:${scoreWindow.from}:${scoreWindow.to}` : null, () => insightService.driverScore(id!, scoreWindow));
  const eventsQ = useApiQuery(id !== null && safetyAllowed ? `drivers:events:${id}:${scoreWindow.from}:${scoreWindow.to}` : null, () => insightService.driverSafetyEvents(id!, { ...scoreWindow, pageNumber: 1, pageSize: 5 }));
  const [pending, setPending] = useState<Pending | null>(null);
  const [assign, setAssign] = useState<AssignForm>(EMPTY_ASSIGN_FORM);
  const [replaceAck, setReplaceAck] = useState(false);
  const [endAt, setEndAt] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  // Secondary reads need their own permission codes; without them the request isn't sent at all.
  const access = useAccess();
  const can = { safety: canViewWidget(access, "drivers.safety"), vehicles: canViewWidget(access, "drivers.vehicleChoices"), deviceAssignments: canViewWidget(access, "vehicles.driverAssignments") };
  // Fetched once per opening of the assign dialog (the key changes with `rev` after every write).
  const vehiclesQ = useApiQuery(pending?.kind === "assign" && can.vehicles ? `drivers:available-vehicles:${rev}` : null, () => vehicleRegistryService.listAllAvailableVehicles());
  const choices = useMemo(() => vehicleChoicesFrom(vehiclesQ.data?.items ?? []), [vehiclesQ.data]);
  const assignable = choices.filter((c) => c.deviceId !== null);
  const chosenDevice = pending?.kind === "assign" && /^\d+$/.test(assign.deviceId) ? Number(assign.deviceId) : null;
  const deviceAssignQ = useApiQuery(chosenDevice !== null && can.deviceAssignments ? `drivers:device-assignments:${chosenDevice}:${rev}` : null, () => operationsService.deviceAssignments(chosenDevice!));
  const driver = detailQ.data;
  const assignErrors = validateAssignForm(assign);
  const review = reviewAssignment(activeAssignments(assignQ.data?.items), activeAssignments(deviceAssignQ.data?.items), assign, id ?? -1);
  const endError = pending?.kind === "end" ? validateEndAt(endAt, pending.assignment) : null;
  const chosen = choices.find((c) => c.deviceId !== null && String(c.deviceId) === assign.deviceId);
  const current = driver?.currentAssignment ?? null;
  const currentRow = activeAssignments(assignQ.data?.items).find((a) => a.id === current?.id) ?? current;
  const assignAllowed = canBeAssigned(driver);

  const refresh = () => {
    setVersion((v) => v + 1);
    onChanged();
  };
  const startAssign = () => {
    setAssign(newAssignForm(dateToIstInput(new Date())));
    setReplaceAck(false);
    setActionError(null);
    setPending({ kind: "assign" });
  };

  async function run() {
    if (!pending || id === null) return;
    setActionError(null);
    try {
      if (pending.kind === "assign") {
        const a = await operationsService.assignVehicle(id, assignRequestBody(assign));
        toast.success(`Assigned to ${vehicleOf(a) ?? chosen?.label ?? "vehicle"}`);
        setAssign(EMPTY_ASSIGN_FORM);
        setReplaceAck(false);
      } else {
        await operationsService.endAssignment(id, pending.assignment.id!, endRequestBody(endAt));
        toast.success("Assignment ended");
        setEndAt("");
      }
      refresh();
    } catch (err) {
      const message = errorText(err);
      setActionError(message);
      toast.error("The server rejected the change", { description: message });
      // Leave the dialog open so the user can correct the input or cancel.
      throw err;
    }
  }

  const score = scoreQ.data?.data.score;
  const login = hasLogin(driver);

  return (
    <>
      <SlideOverPanel
        open={id !== null}
        onOpenChange={(o) => !o && onClose()}
        title={driver?.name ?? (id !== null ? `Driver ${id}` : "")}
        description={driver ? `Driver ID ${driver.id ?? id}${driver.licence?.number ? ` · Licence ${driver.licence.number}` : ""}` : undefined}
        footer={
          driver && (canUpdate || canDelete) ? (
            <div className="flex flex-wrap justify-end gap-2">
              {canDelete ? (
                <Button variant="outline" className="text-danger" onClick={() => onDelete(driver)}>
                  <Trash2 /> Delete
                </Button>
              ) : null}
              {canUpdate && id !== null ? (
                <Button onClick={() => onEdit(id)}>
                  <Pencil /> Edit
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {detailQ.error && !driver ? (
          <ApiErrorState error={detailQ.error} onRetry={detailQ.refetch} />
        ) : !driver ? (
          <LoadingSkeleton variant="list" rows={6} />
        ) : (
          <div className="space-y-5">
            <Section id="dr-personal" icon={UserRound} title="Personal information">
              <dl className="divide-y divide-line">
                <DetailRow label="Full name">{driver.name ?? "—"}</DetailRow>
                <DetailRow label="Status">
                  <DriverStatusBadge status={driver.status} />
                </DetailRow>
                <DetailRow label="Phone">{driver.phone ?? "—"}</DetailRow>
                <DetailRow label="Email">{driver.email ?? "—"}</DetailRow>
                <DetailRow label="Gender">{genderText(driver.gender)}</DetailRow>
                <DetailRow label="Date of birth">{driver.dateOfBirth ? formatDate(driver.dateOfBirth) : "—"}</DetailRow>
                <DetailRow label="Address">{driver.address ?? "—"}</DetailRow>
              </dl>
            </Section>

            <Section
              id="dr-login"
              icon={KeyRound}
              title="Login information"
              action={
                !login && canUpdate && id !== null ? (
                  <Button variant="outline" size="sm" onClick={() => onEdit(id)}>
                    <KeyRound /> Create login
                  </Button>
                ) : null
              }
            >
              <dl className="divide-y divide-line">
                <DetailRow label="Login status">
                  <LoginBadge driver={driver} />
                </DetailRow>
                {login ? <DetailRow label="User ID">{driver.userId}</DetailRow> : null}
                <DetailRow label="Signs in with">{login ? [driver.phone, driver.email].filter(Boolean).join(" or ") || "—" : "—"}</DetailRow>
                {driver.locale ? <DetailRow label="Language">{driver.locale}</DetailRow> : null}
                {driver.timezone ? <DetailRow label="Time zone">{driver.timezone}</DetailRow> : null}
              </dl>
              <p className="mt-1.5 text-xs text-ink-muted">
                {login ? "Passwords are never shown. To set a new one, use Edit → Change password." : "This driver can't sign in to the Driver App. Set a password on Edit to create a login."}
              </p>
            </Section>

            <Section id="dr-licence" icon={IdCard} title="Licence information">
              <dl className="divide-y divide-line">
                <DetailRow label="Licence number">{driver.licence?.number ?? "—"}</DetailRow>
                <DetailRow label="Licence class">{driver.licence?.licenceClass ?? "—"}</DetailRow>
                <DetailRow label="Issued on">{driver.licence?.issuedOn ? formatDate(driver.licence.issuedOn) : "—"}</DetailRow>
                <DetailRow label="Expires on">{driver.licence?.expiresOn ? formatDate(driver.licence.expiresOn) : "—"}</DetailRow>
                <DetailRow label="Licence status">
                  <LicenceBadge driver={driver} showDate={false} />
                </DetailRow>
              </dl>
            </Section>

            <Section id="dr-emergency" icon={Phone} title="Emergency contact">
              <dl className="divide-y divide-line">
                <DetailRow label="Name">{driver.emergencyContactName ?? "—"}</DetailRow>
                <DetailRow label="Phone">{driver.emergencyContactPhone ?? "—"}</DetailRow>
              </dl>
            </Section>

            <Section id="dr-employment" icon={BriefcaseBusiness} title="Employment information">
              <dl className="divide-y divide-line">
                <DetailRow label="Hired on">{driver.hiredOn ? formatDate(driver.hiredOn) : "—"}</DetailRow>
                <DetailRow label="IC card number">{driver.icCardNo ?? "—"}</DetailRow>
                <DetailRow label="Remarks">{driver.remark ?? "—"}</DetailRow>
                <DetailRow label="Created">{driver.createdAt ? formatDateTime(driver.createdAt) : "—"}</DetailRow>
                <DetailRow label="Updated">{driver.updatedAt ? formatDateTime(driver.updatedAt) : "—"}</DetailRow>
              </dl>
            </Section>

            <Section
              id="dr-vehicle"
              icon={Truck}
              title="Vehicle assignment"
              action={
                canUpdate ? (
                  <Button variant="outline" size="sm" onClick={startAssign} disabled={!assignAllowed} title={assignAllowed ? undefined : "Only active drivers can be assigned a vehicle"}>
                    <Truck /> Assign vehicle
                  </Button>
                ) : null
              }
            >
              {current ? (
                <div className="flex items-center gap-2 rounded-inner bg-surface-muted p-3 text-[13px]">
                  <span className="min-w-0 flex-1">
                    {current.deviceId !== undefined ? (
                      <Link className="block truncate font-medium text-brand-deep hover:underline" href={vehicleDetailHref(current.deviceId)}>
                        {vehicleOf(current)}
                      </Link>
                    ) : (
                      <span className="block truncate font-medium">{vehicleOf(current)}</span>
                    )}
                    <span className="block text-xs text-ink-muted tabular">
                      Since {current.assignedFrom ? formatDateTime(current.assignedFrom) : "—"}
                      {current.assignedTo ? ` · until ${formatDateTime(current.assignedTo)}` : " · open-ended"}
                    </span>
                  </span>
                  {canUpdate && currentRow?.id !== undefined ? (
                    <Button variant="ghost" size="sm" onClick={() => (setEndAt(""), setActionError(null), setPending({ kind: "end", assignment: currentRow }))}>
                      <Link2Off /> End
                    </Button>
                  ) : null}
                </div>
              ) : (
                <p className="text-[13px] text-ink-muted">Unassigned.</p>
              )}
              {!assignAllowed && canUpdate ? <p className="mt-1.5 text-xs text-ink-muted">Only active drivers can be assigned a vehicle.</p> : null}
            </Section>

            <Section id="dr-history" icon={History} title="Assignment history">
              {assignQ.error ? (
                <ApiErrorState error={assignQ.error} onRetry={assignQ.refetch} compact />
              ) : !assignQ.data ? (
                <LoadingSkeleton variant="list" rows={3} />
              ) : assignQ.data.items.length === 0 ? (
                <p className="text-[13px] text-ink-muted">No assignments recorded.</p>
              ) : (
                <ul className="divide-y divide-line text-[13px]">
                  {assignQ.data.items.map((a) => (
                    <li key={a.id} className="flex items-center gap-2 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{vehicleOf(a)}</span>
                        <span className="block text-xs text-ink-muted tabular">
                          {a.assignedFrom ? formatDateTime(a.assignedFrom) : "?"} → {a.assignedTo ? formatDateTime(a.assignedTo) : "open"}
                          {a.source ? ` · ${a.source}` : ""}
                        </span>
                      </span>
                      {a.active ? (
                        <StatusBadge size="sm" tone="success">
                          Active
                        </StatusBadge>
                      ) : null}
                      {a.active && a.id !== undefined && canUpdate ? (
                        <Button variant="ghost" size="sm" onClick={() => (setEndAt(""), setActionError(null), setPending({ kind: "end", assignment: a }))}>
                          <Link2Off /> End
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section id="dr-score" icon={ShieldCheck} title={`Safety · ${dayRangeText(scoreRange, scoreNow)}`}>
              {can.safety ? <DateRangePicker label="Safety range" size="sm" className="mb-3" value={scoreRange} now={scoreNow} onChange={setScoreRange} /> : null}
              {!can.safety ? (
                <p className="text-[13px] text-ink-muted">Needs alarm.read to show safety data.</p>
              ) : scoreQ.error ? (
                <ApiErrorState error={scoreQ.error} onRetry={scoreQ.refetch} compact />
              ) : !scoreQ.data ? (
                <LoadingSkeleton variant="list" rows={2} />
              ) : !score ? (
                <p className="text-[13px] text-ink-muted">The server returned no score for this period.</p>
              ) : (
                <dl className="grid grid-cols-3 gap-2 rounded-inner bg-surface-muted p-3 text-center text-xs">
                  <div>
                    <dt className="text-ink-muted">Score</dt>
                    <dd className="text-lg font-semibold tabular">
                      {typeof score.score === "number" ? formatNumber(score.score) : "—"}
                      {score.grade ? <span className="ml-1 text-xs text-ink-muted">({score.grade})</span> : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Alarms · severe</dt>
                    <dd className="text-lg font-semibold tabular">
                      {score.alarmCount ?? "—"} · {score.severeCount ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Distance</dt>
                    <dd className="text-lg font-semibold tabular">{typeof score.distanceKm === "number" ? formatKm(score.distanceKm) : "—"}</dd>
                  </div>
                </dl>
              )}
              {eventsQ.data && eventsQ.data.items.length > 0 ? (
                <ul className="mt-2 divide-y divide-line text-[13px]">
                  {eventsQ.data.items.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="min-w-0 flex-1 truncate">{e.alarmName ?? `Alarm type ${e.alarmTypeId ?? "?"}`}</span>
                      <SeverityBadge severityName={e.severityName} severity={e.severity} unknown="hide" />
                      <span className="shrink-0 text-xs text-ink-muted tabular">{e.alarmTime ? formatDateTime(e.alarmTime) : "—"}</span>
                    </li>
                  ))}
                </ul>
              ) : eventsQ.error ? (
                <p className="mt-2 text-xs text-danger">Safety events unavailable: {describeApiError(eventsQ.error)}</p>
              ) : null}
            </Section>
          </div>
        )}
      </SlideOverPanel>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && (setPending(null), setActionError(null))}
        tone={pending?.kind === "assign" ? "default" : "danger"}
        title={pending?.kind === "assign" ? `Assign a vehicle to ${driver?.name ?? "this driver"}` : `End assignment to ${vehicleOf(pending?.kind === "end" ? pending.assignment : undefined) ?? "this vehicle"}?`}
        // description={
        //   pending?.kind === "assign"
        //     ? "Creates an assignment on the server. It's refused if it overlaps an existing assignment of this driver or vehicle, unless you replace the current one."
        //     : "Ends the assignment on the server — now, or at the time you set."
        // }
        confirmLabel={pending?.kind === "assign" ? (review.replaces ? "Replace and assign" : "Assign") : "End assignment"}
        confirmDisabled={
          pending?.kind === "assign"
            ? Object.keys(assignErrors).length > 0 || !can.vehicles || !assignAllowed || (review.replaces && !replaceAck) || (chosenDevice !== null && can.deviceAssignments && deviceAssignQ.loading)
            : pending?.kind === "end"
              ? endError !== null
              : false
        }
        onConfirm={run}
      >
        {pending?.kind === "end" ? (
          <div className="space-y-2" data-testid="end-assignment">
            <p className="text-[13px] text-ink-muted">
              Started {pending.assignment.assignedFrom ? formatDateTime(pending.assignment.assignedFrom) : "—"}
              {pending.assignment.assignedTo ? ` · scheduled end ${formatDateTime(pending.assignment.assignedTo)}` : " · open-ended"}
            </p>
            <FormField id="end-at" label="End at (IST)" hint="Leave blank to end it now." error={endError ?? undefined}>
              <Input {...fieldA11y("end-at", endError ?? undefined, "x")} type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} />
            </FormField>
          </div>
        ) : null}
        {pending?.kind === "assign" ? (
          <div className="space-y-3">
            <FormField id="as-device" label="Vehicle" error={assign.deviceId ? assignErrors.deviceId : undefined} required>
              {!can.vehicles ? (
                <p className="text-xs text-ink-muted">Choosing a vehicle needs vehicle.read.</p>
              ) : vehiclesQ.error ? (
                <ApiErrorState error={vehiclesQ.error} onRetry={vehiclesQ.refetch} compact />
              ) : vehiclesQ.data && choices.length === 0 ? (
                <p className="text-xs text-ink-muted">No vehicles are available right now.</p>
              ) : (
                <Select value={assign.deviceId} onValueChange={(v) => setAssign({ ...assign, deviceId: v })} disabled={!vehiclesQ.data || assignable.length === 0}>
                  <SelectTrigger id="as-device" className="w-full">
                    <SelectValue placeholder={vehiclesQ.data ? (assignable.length ? "Choose an available vehicle" : "No vehicle with a device to assign") : "Loading available vehicles…"} />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map((c) => (
                      <SelectItem key={c.key} value={c.deviceId !== null ? String(c.deviceId) : `none-${c.key}`} disabled={c.deviceId === null}>
                        <span className="flex flex-col">
                          <span className="font-medium">{c.label}</span>
                          <span className="text-xs text-ink-muted">{c.detail}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {vehiclesQ.data?.truncated ? <p className="text-xs text-ink-muted">Showing the first {vehiclesQ.data.items.length} of {vehiclesQ.data.total} available vehicles.</p> : null}
              {vehiclesQ.data && choices.length > 0 && assignable.length < choices.length ? (
                <p className="text-xs text-ink-muted">Vehicles without a fitted device can&apos;t be assigned to a driver.</p>
              ) : null}
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="as-from" label="Starts (IST)" error={assignErrors.from} required>
                <Input {...fieldA11y("as-from", assignErrors.from)} type="datetime-local" value={assign.from} onChange={(e) => setAssign({ ...assign, from: e.target.value })} />
              </FormField>
              <FormField id="as-to" label="Ends (IST)" error={assignErrors.to}>
                <Input {...fieldA11y("as-to", assignErrors.to, "x")} type="datetime-local" value={assign.to} onChange={(e) => setAssign({ ...assign, to: e.target.value })} />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <Checkbox checked={assign.replaceCurrent} onCheckedChange={(v) => (setAssign({ ...assign, replaceCurrent: v === true }), setReplaceAck(false))} /> Replace the current assignment
            </label>
            <div className="space-y-1.5 rounded-xl bg-surface-muted p-3 text-xs" data-testid="assign-review">
              <p className="font-semibold text-ink">Review</p>
              <p>
                Driver: <span className="font-medium">{driver?.name ?? `Driver ${id}`}</span>
              </p>
              <p>
                Vehicle: <span className="font-medium">{chosenDevice === null ? "—" : (chosen?.label ?? `Device ${chosenDevice}`)}</span>
              </p>
              <p>
                From: {assign.from ? `${assign.from.replace("T", " ")} IST` : "—"} · To: {assign.to ? `${assign.to.replace("T", " ")} IST` : "open-ended"}
              </p>
              {chosenDevice !== null && !can.deviceAssignments ? <p className="text-ink-muted">The vehicle&apos;s current driver can&apos;t be checked (needs driver.read).</p> : null}
              {chosenDevice !== null && deviceAssignQ.error ? <p className="text-danger">Couldn&apos;t check the vehicle&apos;s assignments: {describeApiError(deviceAssignQ.error)}</p> : null}
              {review.conflicts.length ? (
                <ul className="space-y-0.5" aria-label="Active assignments affected">
                  {review.conflicts.map((a) => (
                    <li key={a.id ?? `${a.driverId}-${a.deviceId}`}>
                      Active: {a.driverName ?? `Driver ${a.driverId ?? "?"}`} → {vehicleOf(a)} since {a.assignedFrom ? formatDateTime(a.assignedFrom) : "?"}
                    </li>
                  ))}
                </ul>
              ) : chosenDevice !== null && deviceAssignQ.data ? (
                <p className="text-ink-muted">No active assignment on this driver or vehicle.</p>
              ) : null}
              {review.likelyRefused ? <p className="text-warning">The server is expected to refuse this as an overlapping assignment, unless you replace the current one.</p> : null}
              {review.replaces ? (
                <label className="flex items-start gap-2 text-warning">
                  <Checkbox checked={replaceAck} onCheckedChange={(v) => setReplaceAck(v === true)} aria-label="Confirm ending the active assignment" />
                  <span>I understand this ends the active assignment{review.conflicts.length > 1 ? "s" : ""} listed above.</span>
                </label>
              ) : null}
            </div>
          </div>
        ) : null}
        {actionError ? (
          <p className="mt-3 rounded-inner bg-danger/10 p-2.5 text-[13px] text-danger" role="alert">
            {actionError}
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

// ── Create / edit ───────────────────────────────────────────────────────────

const FIELD_LABELS: Record<DriverTextField, string> = {
  name: "Full name",
  licenceNo: "Licence number",
  licenceClass: "Licence class",
  licenceIssuedOn: "Licence issued on",
  licenceExpiresOn: "Licence expires on",
  icCardNo: "IC card number",
  phone: "Phone",
  email: "Email",
  address: "Address",
  dateOfBirth: "Date of birth",
  emergencyContactName: "Emergency contact name",
  emergencyContactPhone: "Emergency contact phone",
  hiredOn: "Hired on",
  remark: "Remarks",
};
const DATE_INPUTS = new Set<DriverTextField>(["licenceIssuedOn", "licenceExpiresOn", "dateOfBirth", "hiredOn"]);

/** Languages offered for the Driver App login (the server's default is "en"). */
const LOCALES = [
  { value: "en", label: "English (en)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "te", label: "Telugu (te)" },
  { value: "ta", label: "Tamil (ta)" },
  { value: "kn", label: "Kannada (kn)" },
  { value: "ml", label: "Malayalam (ml)" },
  { value: "ms", label: "Malay (ms)" },
];
const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Kuala_Lumpur", "Asia/Jakarta", "Asia/Bangkok", "Asia/Riyadh", "Europe/London", "UTC"];
/** The stored value stays selectable even when it isn't in the list. */
const withCurrent = (list: { value: string; label: string }[], current: string) => (current && !list.some((o) => o.value === current) ? [{ value: current, label: current }, ...list] : list);

function FormSection({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-line p-3.5">
      <legend className="px-1 text-[13px] font-semibold text-ink">{title}</legend>
      {description ? <div className="text-xs text-ink-muted">{description}</div> : null}
      {children}
    </fieldset>
  );
}

function PasswordInput({ id, error, hint, value, onChange, placeholder }: { id: string; error?: string; hint?: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input
        {...fieldA11y(id, error, hint)}
        type={shown ? "text" : "password"}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX}
        className="pr-10"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <Button type="button" variant="ghost" size="icon-xs" className="absolute top-1/2 right-1.5 -translate-y-1/2" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown((s) => !s)}>
        {shown ? <EyeOff /> : <Eye />}
      </Button>
    </div>
  );
}

function DriverFormPanel({ target, session, onClose, onSaved }: { target: FormTarget | null; session: number; onClose: () => void; onSaved: (d: DriverDto) => void }) {
  const editId = target?.mode === "edit" ? target.id : null;
  // Edit always starts from a fresh GET /drivers/{id} (the session changes on every opening).
  const detailQ = useApiQuery(editId !== null ? `drivers:form:${editId}:${session}` : null, () => operationsService.getDriver(editId!));
  const stored = editId !== null ? detailQ.data : undefined;
  const [draft, setDraft] = useState<DriverForm | null>(null);
  const [errors, setErrors] = useState<Errors<DriverField>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmInactive, setConfirmInactive] = useState(false);
  const base = useMemo(() => (target?.mode === "edit" ? (stored ? driverFormFrom(stored) : null) : target ? EMPTY_DRIVER_FORM : null), [target, stored]);
  const ctx: DriverFormContext = target?.mode === "edit" ? (stored ? editContext(stored) : { mode: "edit", hasLogin: false }) : CREATE_CONTEXT;
  const form = draft ?? base;
  const isCreate = target?.mode === "create";

  function close() {
    if (saving) return;
    setDraft(null);
    setErrors({});
    setFailure(null);
    onClose();
  }

  const update = (patch: Partial<DriverForm>) => {
    if (!form) return;
    setDraft({ ...form, ...patch });
    // Clear the error of the field being edited (server errors included).
    const keys = Object.keys(patch) as DriverField[];
    if (keys.some((k) => errors[k])) setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k as DriverField))) as Errors<DriverField>);
  };

  async function save() {
    if (!form || !target || saving) return;
    setSaving(true);
    setFailure(null);
    try {
      const body = driverRequestBody(form, ctx);
      const saved = target.mode === "create" ? await operationsService.createDriver(body) : await operationsService.updateDriver(target.id, body);
      if (target.mode === "create") {
        toast.success(`Driver created${saved.id !== undefined ? ` · ID ${saved.id}` : ""}`, {
          description: hasLogin(saved) ? `Driver App login enabled (user ${saved.userId}).` : "The server didn't report a login for this driver — check Login information.",
        });
      } else {
        toast.success("Driver updated", { description: form.password ? (ctx.hasLogin ? "The new password is in effect." : "Driver App login created.") : undefined });
      }
      setDraft(null);
      setErrors({});
      onSaved(saved);
    } catch (err) {
      setErrors(driverFieldErrors(err));
      setFailure(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form || !target || saving) return;
    const found = validateDriverForm(form, ctx);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      setFailure("Check the highlighted fields.");
      return;
    }
    if (target.mode === "edit" && deactivates(stored, form)) {
      setConfirmInactive(true);
      return;
    }
    void save();
  }

  const text = (f: DriverTextField, extra?: { hint?: string; required?: boolean; className?: string }) =>
    form ? (
      <FormField id={`df-${f}`} label={FIELD_LABELS[f]} error={errors[f]} hint={extra?.hint} required={f === "name" || extra?.required} className={extra?.className}>
        {f === "address" || f === "remark" ? (
          <Textarea {...fieldA11y(`df-${f}`, errors[f], extra?.hint)} rows={2} maxLength={DRIVER_MAX[f]} value={form[f]} onChange={(e) => update({ [f]: e.target.value })} />
        ) : (
          <Input
            {...fieldA11y(`df-${f}`, errors[f], extra?.hint)}
            type={DATE_INPUTS.has(f) ? "date" : f === "email" ? "email" : f.toLowerCase().includes("phone") ? "tel" : "text"}
            autoComplete={f === "email" ? "off" : undefined}
            maxLength={DRIVER_MAX[f]}
            min={f === "licenceExpiresOn" && form.licenceIssuedOn ? form.licenceIssuedOn : undefined}
            value={form[f]}
            onChange={(e) => update({ [f]: e.target.value })}
          />
        )}
      </FormField>
    ) : null;

  const needContact = form ? contactRequired(form, ctx) : false;
  const showPrefs = form ? isCreate || ctx.storedLoginPrefs === true || !ctx.hasLogin : false;
  const prefsActive = form ? sendsLoginPrefs(form, ctx) : false;
  const rules = form ? passwordRules(form.password, form.phone, form.email) : [];
  const loginTitle = isCreate ? "Login credentials" : ctx.hasLogin ? "Change password" : "Create login";

  return (
    <>
      <SlideOverPanel
        open={target !== null}
        onOpenChange={(o) => !o && close()}
        title={isCreate ? "Add driver" : "Edit driver"}
        description={isCreate ? "Creates the driver and their Driver App login" : stored ? `${stored.name ?? "Driver"} · ID ${stored.id ?? editId}` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="driver-form" disabled={!form || saving}>
              {saving ? <Loader2 className="animate-spin" /> : null} {saving ? "Saving…" : isCreate ? "Create driver" : "Save changes"}
            </Button>
          </div>
        }
      >
        {target?.mode === "edit" && detailQ.error && !stored ? (
          <ApiErrorState error={detailQ.error} onRetry={detailQ.refetch} />
        ) : !form ? (
          <LoadingSkeleton variant="list" rows={6} />
        ) : (
          <form id="driver-form" className="space-y-4" onSubmit={onSubmit} noValidate aria-busy={saving}>
            <fieldset disabled={saving} className="space-y-4">
              <FormSection
                title="Personal information"
                // description={
                //   <p className="flex items-start gap-1.5 rounded-inner bg-brand-tint p-2 text-ink">
                //     <KeyRound className="mt-px size-3.5 shrink-0 text-brand" aria-hidden />
                //     <span>
                //       {needContact ? "Enter a phone number or an email (at least one). " : "Phone and email are optional while the driver has no login. "}
                //       The driver signs in to the Driver App with this phone or email.
                //     </span>
                //   </p>
                // }
              >
                {text("name")}
                <div className="grid gap-3 sm:grid-cols-2">
                  {text("phone", { required: needContact && !form.email.trim() })}
                  {text("email", { required: needContact && !form.phone.trim() })}
                  <FormField id="df-gender" label="Gender" error={errors.gender}>
                    <Select value={form.gender || "none"} onValueChange={(v) => update({ gender: v === "none" ? "" : (v as DriverForm["gender"]) })}>
                      <SelectTrigger id="df-gender" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not set</SelectItem>
                        <SelectItem value="M">Male</SelectItem>
                        <SelectItem value="F">Female</SelectItem>
                        <SelectItem value="U">Unspecified</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  {text("dateOfBirth")}
                </div>
                {text("address")}
              </FormSection>

              <FormSection
                title={loginTitle}
                // description={
                //   isCreate
                //     ? "The server creates the driver's Driver App login from the phone or email above and this password."
                //     : ctx.hasLogin
                //       ? "Leave blank to keep the current password. Passwords are never shown."
                //       : "This driver has no login. Set a password to create one (phone or email required); leave blank to keep the driver without a login."
                // }
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField id="df-password" label={isCreate ? "Password" : "New password"} error={errors.password} required={isCreate}>
                    <PasswordInput id="df-password" error={errors.password} value={form.password} onChange={(v) => update({ password: v })} placeholder={isCreate ? undefined : "Leave blank to keep"} />
                  </FormField>
                  <FormField id="df-confirmPassword" label="Confirm password" error={errors.confirmPassword} required={isCreate || form.password !== ""}>
                    <PasswordInput id="df-confirmPassword" error={errors.confirmPassword} value={form.confirmPassword} onChange={(v) => update({ confirmPassword: v })} />
                  </FormField>
                </div>
                {isCreate || form.password ? (
                  <ul className="space-y-0.5 text-xs" aria-label="Password requirements">
                    {rules.map((r) => (
                      <li key={r.id} className={cn("flex items-center gap-1.5", r.met ? "text-success" : "text-ink-muted")}>
                        {r.met ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
                        {r.label}
                        <span className="sr-only">{r.met ? "(met)" : "(not met)"}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {showPrefs ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField id="df-locale" label="Language" error={errors.locale} hint={prefsActive ? undefined : "Used when a login is created."}>
                      <Select value={form.locale || DEFAULT_LOCALE} onValueChange={(v) => update({ locale: v })} disabled={!prefsActive}>
                        <SelectTrigger id="df-locale" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {withCurrent(LOCALES, form.locale).map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField id="df-timezone" label="Time zone" error={errors.timezone}>
                      <Select value={form.timezone || DEFAULT_TIMEZONE} onValueChange={(v) => update({ timezone: v })} disabled={!prefsActive}>
                        <SelectTrigger id="df-timezone" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {withCurrent(
                            TIMEZONES.map((z) => ({ value: z, label: z })),
                            form.timezone
                          ).map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                  </div>
                ) : null}
              </FormSection>

              <FormSection title="Licence information" description="Licence status and days to expiry are calculated by the server from the expiry date.">
                <div className="grid gap-3 sm:grid-cols-2">
                  {text("licenceNo")}
                  {text("licenceClass", { hint: "e.g. LMV, HMV" })}
                  {text("licenceIssuedOn")}
                  {text("licenceExpiresOn")}
                </div>
              </FormSection>

              <FormSection title="Additional information">
                <div className="grid gap-3 sm:grid-cols-2">
                  {text("icCardNo")}
                  {text("hiredOn")}
                  {text("emergencyContactName")}
                  {text("emergencyContactPhone")}
                </div>
                {text("remark")}
                <FormField id="df-status" label="Status" error={errors.status} hint={form.status === "INACTIVE" ? "Inactive drivers can't sign in to the Driver App or be assigned a vehicle." : undefined}>
                  <Select value={form.status} onValueChange={(v) => update({ status: v as DriverForm["status"] })}>
                    <SelectTrigger id="df-status" className="w-full sm:w-1/2">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ACTIVE">Active</SelectItem>
                      <SelectItem value="INACTIVE">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
              </FormSection>
            </fieldset>
            {failure ? (
              <p className="rounded-inner bg-danger/10 p-2.5 text-[13px] text-danger" role="alert">
                {failure}
              </p>
            ) : null}
          </form>
        )}
      </SlideOverPanel>

      <ConfirmDialog
        open={confirmInactive}
        onOpenChange={setConfirmInactive}
        title={`Deactivate ${stored?.name ?? "this driver"}?`}
        description="The driver will be signed out of the app and cannot sign in until the account is activated again."
        confirmLabel="Deactivate and save"
        onConfirm={save}
      />
    </>
  );
}
