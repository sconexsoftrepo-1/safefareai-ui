"use client";

import { useMemo, useState } from "react";
import { collectPages, MAX_PAGE_SIZE } from "@/features/drive-vision/api/fleet-service";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import type { SwapRequestDto } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { formatDateTime } from "@/features/drive-vision/utils/format";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { FormField } from "../shared/form-field";
import { toast } from "../shared/toast-provider";
import { NOTE_MAX, approveBody, decisionErrorAction, initialReplacement, replacementOptions } from "./swap-approval-model";

/** Active drivers for the picker: pages of 100 (the spec's maximum), up to this many pages. */
const DRIVER_PAGES = 10;

/**
 * Approve a PENDING swap request: the owner picks (or confirms) the replacement driver, then
 * POST /swap-requests/{id}/approve { toDriverId, note? }. The server reassigns the trip itself, so the trip is not
 * edited first. A "Dispatch conflicts" 409 keeps the dialog open; any other 409 closes it and reloads the list.
 */
export function ApproveSwapDialog({ swap, onClose, onChanged }: { swap: SwapRequestDto | null; onClose: () => void; onChanged: () => void }) {
  return swap ? <ApproveSwapForm key={swap.id} swap={swap} onClose={onClose} onChanged={onChanged} /> : null;
}

function ApproveSwapForm({ swap, onClose, onChanged }: { swap: SwapRequestDto; onClose: () => void; onChanged: () => void }) {
  const [driversVersion, setDriversVersion] = useState(0);
  const driversQ = useApiQuery(`swap:approve:drivers:${swap.id}:${driversVersion}`, () =>
    collectPages((pageNumber) => operationsService.listDrivers({ status: "ACTIVE", pageNumber, pageSize: MAX_PAGE_SIZE }), DRIVER_PAGES)
  );
  const options = useMemo(() => replacementOptions(driversQ.data?.items ?? [], swap), [driversQ.data, swap]);
  // Until the owner picks, the request's own driver (if selectable) is the selection.
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? initialReplacement(options, swap);
  const [note, setNote] = useState("");
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const body = approveBody(selected, note);
  const chosen = options.find((o) => o.value === selected);

  async function approve() {
    if (!swap.id || !body) {
      setError({ message: "Select a replacement driver." });
      throw new Error("no driver");
    }
    setError(null);
    try {
      const res = await operationsService.decideSwap(swap.id, "approve", body);
      toast.success("Swap approved", { description: `${res.toDriverName ?? chosen?.label ?? "The new driver"} now has the trip and must accept it.` });
      onChanged();
    } catch (err) {
      const action = decisionErrorAction(err);
      if (action.closeAndReload) {
        // The request (or trip) changed elsewhere: close and show the current list.
        toast.error("This swap can't be approved any more", { description: action.message });
        onChanged();
        return;
      }
      if (action.reloadDrivers) {
        setPicked("");
        setDriversVersion((v) => v + 1);
      }
      setError({ message: action.message, hint: action.hint });
      throw err;
    }
  }

  const loading = !driversQ.data && !driversQ.error;
  const truncated = driversQ.data?.truncated;

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Approve this swap?"
      // description={`${swap.dispatchTitle ?? `Dispatch ${swap.dispatchId}`}${swap.scheduledStart ? ` · ${formatDateTime(swap.scheduledStart)}` : ""}. Requested by ${swap.fromDriverName ?? "the driver"}${swap.reason ? `: “${swap.reason}”` : ""}. The trip goes to the replacement driver, who has to accept it.`}
      confirmLabel="Approve"
      confirmDisabled={!body || note.length > NOTE_MAX || loading}
      onConfirm={approve}
    >
      <div className="space-y-3">
        <FormField
          id="swap-to"
          label="Replacement driver"
          required
          hint={typeof swap.toDriverId === "number" ? "The driver named in the request is preselected. You can change it." : "The request doesn't name a replacement. Choose one."}
          error={driversQ.error ? "Couldn't load the drivers. Close and try again." : undefined}
        >
          <Select value={selected || undefined} onValueChange={(v) => (setPicked(v), setError(null))} disabled={loading || !!driversQ.error}>
            <SelectTrigger id="swap-to" className="w-full">
              <SelectValue placeholder={loading ? "Loading drivers…" : "Select a driver"} />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                  {o.label}
                  {o.note ? <span className={o.disabled || o.warn ? "ml-2 text-xs text-danger" : "ml-2 text-xs text-ink-muted"}>{o.note}</span> : null}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        {chosen?.warn ? <p className="text-xs text-danger">This driver&apos;s licence expires before the trip ends, so the server will refuse it.</p> : null}
        {truncated ? <p className="text-xs text-ink-muted">Showing the first {options.length} active drivers.</p> : null}
        {!loading && !driversQ.error && options.length === 0 ? <p className="text-xs text-danger">There are no other active drivers to choose.</p> : null}
        {/* <p className="text-xs text-ink-muted">Leave and other trips aren&apos;t shown here; the server checks them when you approve.</p> */}
        <FormField id="swap-approve-note" label="Note (optional)" error={note.length > NOTE_MAX ? `Use ${NOTE_MAX} characters or fewer.` : undefined}>
          <Textarea id="swap-approve-note" rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
        {error ? (
          <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger" role="alert">
            <p>{error.message}</p>
            {error.hint ? <p className="mt-0.5 text-ink-muted">{error.hint}</p> : null}
          </div>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
