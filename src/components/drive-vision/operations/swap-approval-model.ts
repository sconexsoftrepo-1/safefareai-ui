import { describeApiError, isApiError } from "@/features/drive-vision/api/errors";
import type { DriverRow, SwapRequestDto } from "@/features/drive-vision/api/types";

/**
 * Dispatch → Swap requests: approve / reject rules (backend swap-approval contract). Pure: unit-tested.
 *
 *   GET  /swap-requests                 the list; only PENDING requests can be decided
 *   GET  /drivers?status=ACTIVE         replacement options (pages of 100)
 *   POST /swap-requests/{id}/approve    { toDriverId (always), note? } — the server reassigns the trip itself
 *   POST /swap-requests/{id}/reject     { note? }
 *
 * The trip is never edited first (PUT /dispatches/{id}): changing its driver cancels the pending swap request.
 */

const upper = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();

/** [1] Approve / Reject only while the request is PENDING. */
export const canDecideSwap = (s: Pick<SwapRequestDto, "status">) => upper(s.status) === "PENDING";

/** [5] The list's replacement column. */
export const replacementLabel = (s: Pick<SwapRequestDto, "toDriverName" | "toDriverId">) => s.toDriverName?.trim() || (typeof s.toDriverId === "number" ? `Driver ${s.toDriverId}` : "Not selected");

export const NOTE_MAX = 500;

export interface ReplacementOption {
  value: string;
  label: string;
  disabled: boolean;
  /** Licence note shown next to the name. */
  note?: string;
  /** True when the licence expires before the trip ends: allowed, but the server will refuse it. */
  warn?: boolean;
}

const day = (iso: string | undefined) => (iso ? iso.slice(0, 10) : "");

/**
 * [2] Replacement options: every active driver except the one who asked. EXPIRED is disabled; EXPIRING shows its
 * date (and warns when that is before the trip ends); MISSING says so; VALID is plain.
 */
export function replacementOptions(drivers: DriverRow[], swap: Pick<SwapRequestDto, "fromDriverId" | "scheduledEnd">): ReplacementOption[] {
  const tripEnd = swap.scheduledEnd ? Date.parse(swap.scheduledEnd) : NaN;
  return drivers
    .filter((d): d is DriverRow & { id: number } => typeof d.id === "number" && d.id !== swap.fromDriverId)
    .map((d) => {
      const status = upper(d.licence?.status);
      const label = d.name?.trim() || `Driver ${d.id}`;
      if (status === "EXPIRED") return { value: String(d.id), label, disabled: true, note: "Licence expired" };
      if (status === "MISSING") return { value: String(d.id), label, disabled: false, note: "No licence on file" };
      if (status === "EXPIRING") {
        const expires = d.licence?.expiresOn ? Date.parse(d.licence.expiresOn) : NaN;
        const warn = Number.isFinite(expires) && Number.isFinite(tripEnd) && expires < tripEnd;
        return { value: String(d.id), label, disabled: false, note: `Licence expires ${day(d.licence?.expiresOn) || "soon"}${warn ? " (before this trip ends)" : ""}`, warn };
      }
      return { value: String(d.id), label, disabled: false };
    });
}

/** [2] The driver the request names, when it is still a selectable option; otherwise nothing (the owner chooses). */
export function initialReplacement(options: ReplacementOption[], swap: Pick<SwapRequestDto, "toDriverId">): string {
  if (typeof swap.toDriverId !== "number") return "";
  const named = options.find((o) => o.value === String(swap.toDriverId));
  return named && !named.disabled ? named.value : "";
}

/** [4] The approve body: toDriverId always, note only when given (trimmed, max 500). Null when no driver is chosen. */
export function approveBody(toDriver: string, note: string): { toDriverId: number; note?: string } | null {
  const id = Number(toDriver);
  if (!toDriver || !Number.isInteger(id) || id <= 0) return null;
  const n = note.trim();
  return n ? { toDriverId: id, note: n.slice(0, NOTE_MAX) } : { toDriverId: id };
}

/** Conflict codes another driver can't solve (the vehicle is the problem). */
const VEHICLE_CODES = ["VEHICLE_DOUBLE_BOOKED", "VEHICLE_SERVICE_ACTIVE"];

export interface DecisionErrorAction {
  /** The server's own text (msg), or a fallback. */
  message: string;
  /** Close the dialog and reload the list: the request or trip changed under us. */
  closeAndReload: boolean;
  /** Reload the driver options (a driver was deleted). */
  reloadDrivers: boolean;
  /** An extra hint for the dialog, e.g. "pick another driver". */
  hint?: string;
}

/**
 * [6] What to do with an approve / reject error (section 4 of the contract). A 409 "Dispatch conflicts: …" keeps the
 * dialog open (another driver may solve it, unless only vehicle codes are listed); every other 409 means the list is
 * out of date. Uses the server's `msg` whenever there is one.
 */
export function decisionErrorAction(err: unknown): DecisionErrorAction {
  if (!isApiError(err) || err.kind !== "http") {
    return { message: describeApiError(err), closeAndReload: false, reloadDrivers: false };
  }
  const msg = err.message?.trim() ?? "";
  if (err.status === 403) return { message: msg || "You don't have permission to decide swap requests (dispatch.update).", closeAndReload: false, reloadDrivers: false };
  if (err.status === 409) {
    if (/^dispatch conflicts/i.test(msg)) {
      const codes = [...msg.matchAll(/\b([A-Z]+(?:_[A-Z]+)+)\b/g)].map((m) => m[1]);
      const vehicleOnly = codes.length > 0 && codes.every((c) => VEHICLE_CODES.includes(c));
      const driverFixable = codes.some((c) => c.startsWith("DRIVER_") || c.startsWith("LICENCE_"));
      return {
        message: msg,
        closeAndReload: false,
        reloadDrivers: false,
        hint: vehicleOnly ? "The vehicle is the problem, so another driver won't help." : driverFixable ? "Choose another driver and approve again." : undefined,
      };
    }
    return { message: msg || "This swap request is no longer pending.", closeAndReload: true, reloadDrivers: false };
  }
  if (err.status === 400 && /unknown driver/i.test(msg)) return { message: msg, closeAndReload: false, reloadDrivers: true, hint: "The driver list was reloaded. Choose a driver again." };
  if (err.status === 400) return { message: msg || "The server didn't accept the request.", closeAndReload: false, reloadDrivers: false, hint: /different driver/i.test(msg) ? "Choose someone other than the driver who asked." : /toDriverId is required/i.test(msg) ? "Select a replacement driver." : undefined };
  return { message: msg || `Request failed (HTTP ${err.status}).`, closeAndReload: false, reloadDrivers: false };
}
