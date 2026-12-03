"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleDashed, Loader2, Map as MapIcon, ShieldCheck, Truck, TriangleAlert, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import { describeApiError, isApiError } from "@/features/drive-vision/api/errors";
import type { DispatchCheckResult, DispatchDto } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { cn } from "@/lib/utils";
import { ApiErrorState } from "../shared/api-states";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { LoadingSkeleton } from "../shared/feedback";
import { fieldA11y } from "../shared/form-field";
import { toast } from "../shared/toast-provider";
import type { Errors } from "../settings/settings-model";
import { AdvancedArrivalSettings, DisclosureButton, RouteBuilder, RouteMapPanel, useRoutePlanner } from "./dispatch-route-editor";
import { DISPATCH_MAX, EMPTY_DISPATCH_FORM, dispatchFormFrom, dispatchRequestBody, journeyBlocker, journeyReadiness, scheduleSummary, validateDispatchForm, type DispatchField, type DispatchForm, type ReadinessItem } from "./operations-model";
import { SearchableSelect } from "./searchable-select";
import { usePickers } from "./use-pickers";

/** Form fields the server's fieldErrors may name. */
const FIELDS: DispatchField[] = [
  "deviceId",
  "driverId",
  "title",
  "origin",
  "destination",
  "routeNotes",
  "instructions",
  "reportingTime",
  "scheduledStart",
  "scheduledEnd",
  "originLat",
  "destinationLat",
  "originRadiusM",
  "destinationRadiusM",
  "destinationDwellSeconds",
  "waypoints",
  "routePolyline",
];
/** Server field names that map onto one form field. */
const FIELD_ALIASES: Record<string, DispatchField> = { originLon: "originLat", destinationLon: "destinationLat", fromAddress: "origin", toAddress: "destination", originPlaceId: "origin", destinationPlaceId: "destination", estimatedDistanceM: "routePolyline", estimatedDurationS: "routePolyline" };

/** A secondary form group: a quiet heading, optional right-side note, compact content. */
function Group({ id, title, aside, children }: { id: string; title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={id} className="text-[13px] font-semibold text-ink">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Optional driver-facing text, collapsed until opened (or when it has content or an error). */
function DriverNotes({ form, edit, errors }: { form: DispatchForm; edit: (patch: Partial<DispatchForm>) => void; errors: Errors<DispatchField> }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const filled = [form.instructions, form.routeNotes].filter((v) => v.trim()).length;
  const shown = open || !!errors.instructions || !!errors.routeNotes;
  return (
    <div>
      <DisclosureButton title="Driver instructions & notes" summary={filled ? `${filled} of 2 added` : "Optional"} open={shown} controls={panelId} onToggle={() => setOpen((o) => !o)} />
      {shown ? (
        <div id={panelId} className="space-y-2.5 px-3.5 pb-3.5">
          <Field id="dpf-instructions" label="Instructions for the driver" error={errors.instructions}>
            <Textarea {...fieldA11y("dpf-instructions", errors.instructions)} rows={3} className="min-h-0 resize-y rounded-[12px] text-[13px]" maxLength={DISPATCH_MAX.instructions} placeholder="e.g. Pick up staff at Gate 2, call the supervisor on arrival." value={form.instructions} onChange={(e) => edit({ instructions: e.target.value })} />
          </Field>
          <Field id="dpf-routeNotes" label="Route notes" error={errors.routeNotes}>
            <Textarea {...fieldA11y("dpf-routeNotes", errors.routeNotes)} rows={2} className="min-h-0 resize-y rounded-[12px] text-[13px]" maxLength={DISPATCH_MAX.routeNotes} placeholder="e.g. Avoid the flyover during peak hours." value={form.routeNotes} onChange={(e) => edit({ routeNotes: e.target.value })} />
          </Field>
        </div>
      ) : null}
    </div>
  );
}

/** Footer readiness: the outstanding requirements as small chips (click → go to the field), or a ready line. */
function Readiness({ items, checkedCurrent, conflicted, onGo }: { items: ReadinessItem[]; checkedCurrent: boolean; conflicted: boolean; onGo: (item: ReadinessItem) => void }) {
  if (!items.length)
    return (
      <p id="jw-readiness" className={cn("flex items-center gap-1.5 text-[12px] font-medium", conflicted ? "text-ink" : "text-success")} role="status">
        {conflicted ? <TriangleAlert className="size-3.5 text-serious" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />}
        {conflicted ? "Conflicts reported — the server may reject this journey." : checkedCurrent ? "Ready — no conflicts found." : "Ready"}
      </p>
    );
  return (
    <div id="jw-readiness" className="flex flex-wrap items-center gap-1.5" role="status" aria-live="polite">
      <span className="text-[11.5px] text-ink-muted">{items.length === 1 && items[0].key === "check" ? "Last step:" : "To continue:"}</span>
      {items.map((it) => (
        <button key={it.key} type="button" onClick={() => onGo(it)} className="inline-flex h-6 items-center gap-1 rounded-full bg-surface-muted px-2 text-[11.5px] font-medium text-ink hover:bg-brand-soft focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none">
          {it.key === "route" && it.label.endsWith("…") ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <CircleDashed className="size-3 text-ink-subtle" aria-hidden />}
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Field({ id, label, error, hint, required, children }: { id: string; label: string; error?: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-[12px] font-medium text-ink-muted">
        {label}
        {required ? <span className="text-danger" aria-hidden> *</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[11px] text-ink-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const INPUT = "h-10 rounded-[12px] text-[13px]";

/**
 * Create / edit a journey (dispatch) in a map-first workspace: journey configuration on the left (scrolls on its own,
 * sticky actions), the route map on the right. Same requests as before — POST /dispatches/check for conflicts, then
 * POST /dispatches (create) or PUT /dispatches/{id} (edit) after confirmation — and the same validation and body.
 */
export function JourneyWorkspace({ mode, dispatchId, onClose, onSaved }: { mode: "create" | "edit"; dispatchId: number | null; onClose: () => void; onSaved: (d: DispatchDto) => void }) {
  const detailQ = useApiQuery(mode === "edit" && dispatchId !== null ? `dispatch:form:${dispatchId}` : null, () => operationsService.getDispatch(dispatchId!));
  const pickers = usePickers(true);
  const base = useMemo(() => (mode === "edit" ? (detailQ.data ? dispatchFormFrom(detailQ.data) : null) : EMPTY_DISPATCH_FORM), [mode, detailQ.data]);
  const [draft, setDraft] = useState<DispatchForm | null>(null);
  const form = draft ?? base;
  // Server field errors from the last request; client validation is shown live once a check was attempted.
  const [errors, setErrors] = useState<Errors<DispatchField>>({});
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [check, setCheck] = useState<{ form: DispatchForm; result: DispatchCheckResult } | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [tab, setTab] = useState<"details" | "map">("details");
  const checkRef = useRef<HTMLDivElement>(null);
  const checkedCurrent = check !== null && form !== null && JSON.stringify(check.form) === JSON.stringify(form);

  const edit = (patch: Partial<DispatchForm>) => form && setDraft({ ...form, ...patch });
  const planner = useRoutePlanner(form ?? EMPTY_DISPATCH_FORM, edit);
  const liveErrors = form ? validateDispatchForm(form) : {};
  const gate = { errors: liveErrors, routing: planner.routing, stale: planner.stale, checkedCurrent };
  const blocker = form ? journeyBlocker(gate) : "fields";
  const readiness = form ? journeyReadiness(gate) : [];
  const shownErrors: Errors<DispatchField> = attempted ? { ...errors, ...liveErrors } : errors;
  const summary = form ? scheduleSummary(form) : null;

  useEffect(() => {
    if (check) checkRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [check]);

  function fieldErrorsFrom(err: unknown) {
    const map = isApiError(err) ? err.fieldErrorMap() : {};
    const known: Errors<DispatchField> = {};
    for (const f of FIELDS) if (map[f]) known[f] = map[f];
    for (const [k, msg] of Object.entries(map)) {
      const f = FIELD_ALIASES[k] ?? (k.startsWith("waypoints") ? "waypoints" : null);
      if (f && !known[f]) known[f] = msg;
    }
    setErrors(known);
    setFailure(Object.keys(known).length > 0 ? null : describeApiError(err));
  }

  /** POST /dispatches/check — validates the draft on the server; creates nothing. */
  async function runCheck() {
    if (!form || checking) return;
    const found = validateDispatchForm(form);
    setAttempted(true);
    setErrors({});
    setFailure(null);
    if (Object.keys(found).length > 0) {
      setTab("details");
      return;
    }
    setChecking(true);
    try {
      setCheck({ form, result: await operationsService.checkDispatch(dispatchRequestBody(form)) });
    } catch (err) {
      fieldErrorsFrom(err);
    } finally {
      setChecking(false);
    }
  }

  async function save() {
    if (!form) return;
    try {
      const body = dispatchRequestBody(form);
      const saved = mode === "create" ? await operationsService.createDispatch(body) : await operationsService.updateDispatch(dispatchId!, body);
      toast.success(mode === "create" ? "Journey created" : "Journey updated", { description: saved.status ? `Server status: ${saved.status}` : undefined });
      setDraft(null);
      setCheck(null);
      onSaved(saved);
    } catch (err) {
      fieldErrorsFrom(err);
      toast.error(mode === "create" ? "The journey wasn't created" : "The journey wasn't saved", { description: describeApiError(err) });
      throw err;
    }
  }

  const leave = () => (draft !== null ? setDiscarding(true) : onClose());

  /** A readiness chip: show the field errors, then move to the field (or run the check / reveal the route). */
  function goTo(item: ReadinessItem) {
    if (item.key === "check") return void runCheck();
    setAttempted(true);
    setTab("details");
    const target = item.focus ?? (item.key === "route" ? "jw-route" : null);
    if (!target) return;
    requestAnimationFrame(() => {
      const el = document.getElementById(target);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      if (item.focus) el?.focus({ preventScroll: true });
    });
  }
  const conflicts = checkedCurrent ? (check.result.conflicts ?? []) : [];
  const failed = conflicts.filter((c) => !c.passed);

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-[18px] border border-line bg-surface shadow-card",
        "lg:grid lg:h-[calc(100dvh-10.5rem)] lg:min-h-[600px] lg:grid-cols-[minmax(380px,440px)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)_auto] xl:grid-cols-[460px_minmax(0,1fr)]"
      )}
    >
      {/* Header */}
      <header className="order-1 flex items-center gap-2 border-b border-line px-4 py-3 lg:col-start-1 lg:row-start-1 lg:border-r">
        <Button variant="ghost" size="icon-sm" aria-label="Back to journeys" onClick={leave}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] font-bold text-ink">{mode === "create" ? "New journey" : "Edit journey"}</h2>
        </div>
        <div className="flex rounded-full bg-surface-muted p-0.5 lg:hidden" role="tablist" aria-label="Workspace view">
          {(["details", "map"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={cn("h-8 rounded-full px-3 text-[12.5px] font-medium", tab === t ? "bg-surface text-ink shadow-sm" : "text-ink-muted")} onClick={() => setTab(t)}>
              {t === "details" ? "Details" : "Map"}
            </button>
          ))}
        </div>
      </header>

      {/* Form (scrolls on its own on desktop) */}
      <div className={cn("order-2 min-h-0 lg:col-start-1 lg:row-start-2 lg:overflow-y-auto lg:border-r lg:border-line", tab === "map" && "max-lg:hidden")}>
        {mode === "edit" && detailQ.error && !detailQ.data ? (
          <ApiErrorState error={detailQ.error} onRetry={detailQ.refetch} />
        ) : !form ? (
          <div className="p-4">
            <LoadingSkeleton variant="list" rows={8} />
          </div>
        ) : (
          <form
            id="journey-form"
            className="space-y-5 px-4 py-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void runCheck();
            }}
          >
            <Field id="dpf-title" label="Journey name" required error={shownErrors.title}>
              <Input {...fieldA11y("dpf-title", shownErrors.title)} className={cn(INPUT, "text-[14px] font-medium")} maxLength={DISPATCH_MAX.title} placeholder="e.g. Depot to HITEC City — morning run" value={form.title} onChange={(e) => edit({ title: e.target.value })} />
            </Field>

            {/* The primary task: the only tinted block on the form. */}
            <section id="jw-route" aria-labelledby="jw-route-title" className="-mx-1 scroll-mt-4 space-y-3 rounded-[16px] border border-brand-line bg-brand-tint/60 p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-brand text-white shadow-brand-soft" aria-hidden>
                  <MapIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <h3 id="jw-route-title" className="text-[15px] font-bold text-ink">
                    Plan your route
                  </h3>
                  <p className="text-[11.5px] text-ink-muted">Origin, optional stops and destination</p>
                </div>
              </div>
              <RouteBuilder form={form} errors={shownErrors} planner={planner} />
            </section>

            <Group id="jw-assign" title="Assignment">
              <div className="@container">
                <div className="grid gap-2.5 @sm:grid-cols-2">
                  <Field id="dpf-driverId" label="Driver" required error={shownErrors.driverId}>
                    <SearchableSelect id="dpf-driverId" icon={UserRound} value={form.driverId} options={pickers.drivers} onChange={(v) => edit({ driverId: v })} placeholder="Choose a driver" searchPlaceholder="Search by name, ID or phone" loading={pickers.loading} error={pickers.error ? `Couldn't load drivers: ${describeApiError(pickers.error)}` : null} emptyText="No active drivers in this tenant" invalid={!!shownErrors.driverId} />
                  </Field>
                  <Field id="dpf-deviceId" label="Vehicle" required error={shownErrors.deviceId}>
                    <SearchableSelect id="dpf-deviceId" icon={Truck} value={form.deviceId} options={pickers.devices} onChange={(v) => edit({ deviceId: v })} placeholder="Choose a vehicle" searchPlaceholder="Search by name or terminal" loading={pickers.loading} error={pickers.error ? `Couldn't load vehicles: ${describeApiError(pickers.error)}` : null} emptyText="No vehicles in this tenant" invalid={!!shownErrors.deviceId} />
                  </Field>
                </div>
              </div>
              {pickers.driversTruncated ? <p className="text-[11px] text-ink-subtle">Showing the first 100 active drivers.</p> : null}
            </Group>

            <Group id="jw-schedule" title="Schedule" aside={<span className="text-[11px] text-ink-subtle">Fleet time (IST)</span>}>
              <div className="grid grid-cols-2 gap-2.5">
                <Field id="dpf-scheduledStart" label="Scheduled start" required error={shownErrors.scheduledStart}>
                  <Input {...fieldA11y("dpf-scheduledStart", shownErrors.scheduledStart)} className={INPUT} type="datetime-local" value={form.scheduledStart} onChange={(e) => edit({ scheduledStart: e.target.value })} />
                </Field>
                <Field id="dpf-scheduledEnd" label="Scheduled end" required error={shownErrors.scheduledEnd}>
                  <Input {...fieldA11y("dpf-scheduledEnd", shownErrors.scheduledEnd)} className={INPUT} type="datetime-local" min={form.scheduledStart || undefined} value={form.scheduledEnd} onChange={(e) => edit({ scheduledEnd: e.target.value })} />
                </Field>
              </div>
              <div className="grid grid-cols-2 items-start gap-2.5">
                <Field id="dpf-reportingTime" label="Reporting time · optional" hint="When the driver should report" error={shownErrors.reportingTime}>
                  <Input {...fieldA11y("dpf-reportingTime", shownErrors.reportingTime, "When the driver should report")} className={cn(INPUT, "h-9 text-[12.5px]")} type="datetime-local" value={form.reportingTime} onChange={(e) => edit({ reportingTime: e.target.value })} />
                </Field>
                {summary ? (
                  <p className="mt-5 rounded-[10px] bg-surface-muted px-2.5 py-1.5 text-[11.5px] leading-snug text-ink">
                    <span className="font-medium">{summary.start}</span>
                    {summary.end ? <> → <span className="font-medium">{summary.end}</span></> : null}
                    {summary.length ? <span className="text-ink-muted"> · {summary.length}</span> : null}
                  </p>
                ) : null}
              </div>
            </Group>

            {/* Optional settings, collapsed: one quiet group, divided rows. */}
            <div className="divide-y divide-line rounded-[14px] border border-line">
              <AdvancedArrivalSettings form={form} edit={edit} errors={shownErrors} />
              <DriverNotes form={form} edit={edit} errors={shownErrors} />
            </div>

            {failure ? (
              <p className="rounded-[12px] bg-danger-soft px-3 py-2 text-[12.5px] text-ink" role="alert">
                {failure}
              </p>
            ) : null}

            {checkedCurrent ? (
              <div ref={checkRef} className={cn("rounded-[14px] border p-3.5", check.result.ok ? "border-success/30 bg-success-soft/50" : "border-warning/40 bg-warning-soft/50")} role="status">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  {check.result.ok ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <TriangleAlert className="size-4 text-serious" aria-hidden />}
                  {check.result.ok ? "No conflicts found" : `${failed.length || conflicts.length} conflict${(failed.length || conflicts.length) === 1 ? "" : "s"} need attention`}
                </p>
                {conflicts.length ? (
                  <ul className="mt-2 space-y-1.5 text-[12.5px]">
                    {conflicts.map((c, i) => (
                      <li key={`${c.code}-${i}`} className="flex items-start gap-2">
                        {c.passed ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-label="Passed" /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-serious" aria-label="Failed" />}
                        <span className="min-w-0">
                          {c.message ?? c.code ?? "Check"}
                          {c.code || c.severity ? <span className="ml-1 font-mono text-[10.5px] text-ink-muted">{[c.code, c.severity].filter(Boolean).join(" · ")}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {!check.result.ok ? <p className="mt-2 text-[11.5px] text-ink-muted">Change the driver, vehicle or times to resolve them. The server may reject a journey with blocking conflicts.</p> : null}
              </div>
            ) : null}
          </form>
        )}
      </div>

      {/* Map (right column on desktop; its own tab on small screens) */}
      <div className={cn("order-3 h-[62dvh] min-h-[360px] bg-[var(--dv-map-land)] lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:h-auto", tab === "details" && "max-lg:hidden")}>
        {form ? <RouteMapPanel form={form} planner={planner} /> : <LoadingSkeleton variant="chart" className="h-full" />}
      </div>

      {/* Sticky actions */}
      <footer className="sticky bottom-0 order-4 z-[3] space-y-2 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:col-start-1 lg:row-start-3 lg:border-r">
        {form ? <Readiness items={readiness} checkedCurrent={checkedCurrent} conflicted={checkedCurrent && !check.result.ok} onGo={goTo} /> : null}
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" className="text-ink-muted" onClick={leave}>
            Cancel
          </Button>
          <Button type="submit" form="journey-form" variant="outline" className="ml-auto" disabled={!form || checking}>
            {checking ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Check conflicts
          </Button>
          <Button type="button" variant="brand" onClick={() => setConfirming(true)} disabled={!form || blocker !== null || checking} aria-describedby={blocker ? "jw-readiness" : undefined}>
            {mode === "create" ? "Create journey" : "Save changes"}
          </Button>
        </div>
      </footer>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="default"
        title={mode === "create" ? "Create this journey?" : "Save changes to this journey?"}
        description={checkedCurrent && !check.result.ok ? "The server reported conflicts for this draft. It may reject the request." : "The journey is saved on the server and the driver may be notified."}
        confirmLabel={mode === "create" ? "Create journey" : "Save"}
        onConfirm={save}
      />
      <ConfirmDialog open={discarding} onOpenChange={setDiscarding} tone="danger" title="Discard this journey?" description="Your changes haven't been saved." confirmLabel="Discard" onConfirm={() => (setDraft(null), onClose())} />
    </div>
  );
}
