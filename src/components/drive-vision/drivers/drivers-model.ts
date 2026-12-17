import type { AssignDriverRequest, AssignmentDto, DriverDto, DriverRequest, DriverRow, EndAssignmentRequest, LicenceStatus, VehicleRow } from "@/features/drive-vision/api/types";
import { isApiError } from "@/features/drive-vision/api/errors";
import { PHONE_PATTERN, type Errors } from "../settings/settings-model";
import type { Tone } from "../shared/status-badge";
import { istInputToDate } from "../trips/track-model";

/** Client checks mirroring DriverRequest / AssignRequest in the spec. Pure: unit-tested. */

export const DRIVER_TEXT_FIELDS = [
  "name",
  "licenceNo",
  "licenceClass",
  "licenceIssuedOn",
  "licenceExpiresOn",
  "icCardNo",
  "phone",
  "email",
  "address",
  "dateOfBirth",
  "emergencyContactName",
  "emergencyContactPhone",
  "hiredOn",
  "remark",
] as const;
export type DriverTextField = (typeof DRIVER_TEXT_FIELDS)[number];
export type LoginField = "password" | "confirmPassword" | "locale" | "timezone";
export type DriverField = DriverTextField | LoginField | "gender" | "status";

export const DEFAULT_LOCALE = "en";
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export type DriverForm = Record<DriverTextField, string> & {
  /** "" = not sent. */
  gender: "" | "M" | "F" | "U";
  status: "ACTIVE" | "INACTIVE";
  /** Write-only. Create: required. Edit: "" = keep the current password. Never trimmed. */
  password: string;
  /** Checked on the client only; never sent. */
  confirmPassword: string;
  locale: string;
  timezone: string;
};

export const EMPTY_DRIVER_FORM: DriverForm = {
  ...(Object.fromEntries(DRIVER_TEXT_FIELDS.map((f) => [f, ""])) as Record<DriverTextField, string>),
  gender: "",
  status: "ACTIVE",
  password: "",
  confirmPassword: "",
  locale: DEFAULT_LOCALE,
  timezone: DEFAULT_TIMEZONE,
};

/**
 * How the form is being used. `hasLogin`: the stored driver has a userId. `storedLoginPrefs`: the server returned the
 * login's locale / time zone on GET /drivers/{id}, so the edit form shows and resends them.
 */
export interface DriverFormContext {
  mode: "create" | "edit";
  hasLogin: boolean;
  storedLoginPrefs?: boolean;
}

export const CREATE_CONTEXT: DriverFormContext = { mode: "create", hasLogin: false };

/** Login status from the record: a linked userId means the driver can sign in to the Driver App. */
export const hasLogin = (d: Pick<DriverDto, "userId"> | undefined) => d?.userId !== undefined && d?.userId !== null;

/** True when this save sets a password: always on create, on edit only when one was typed. */
export const setsPassword = (form: DriverForm, ctx: DriverFormContext) => ctx.mode === "create" || form.password !== "";

/** True when locale / time zone are part of this save. */
export const sendsLoginPrefs = (form: DriverForm, ctx: DriverFormContext) =>
  ctx.mode === "create" || ctx.storedLoginPrefs === true || (!ctx.hasLogin && form.password !== "");

/** Phone or email is the driver's sign-in id: required whenever there is, or will be, a login. */
export const contactRequired = (form: DriverForm, ctx: DriverFormContext) => ctx.mode === "create" || ctx.hasLogin || form.password !== "";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 72;

export interface PasswordRule {
  id: "length" | "letterDigit" | "notContact";
  label: string;
  met: boolean;
}

/** The password policy, rule by rule (shown under the field, and used by validation). */
export function passwordRules(password: string, phone: string, email: string): PasswordRule[] {
  const pw = password;
  const sameAs = (v: string, caseless: boolean) => {
    const t = v.trim();
    return t !== "" && (caseless ? pw.trim().toLowerCase() === t.toLowerCase() : pw.trim() === t);
  };
  return [
    { id: "length", label: `${PASSWORD_MIN}–${PASSWORD_MAX} characters`, met: pw.length >= PASSWORD_MIN && pw.length <= PASSWORD_MAX },
    { id: "letterDigit", label: "At least one letter and one number", met: /\p{L}/u.test(pw) && /\d/.test(pw) },
    { id: "notContact", label: "Not the same as the phone or email", met: pw !== "" && !sameAs(phone, false) && !sameAs(email, true) },
  ];
}

/** First unmet rule as a sentence, or null when the password is acceptable. */
export function passwordProblem(password: string, phone: string, email: string): string | null {
  const unmet = passwordRules(password, phone, email).find((r) => !r.met);
  if (!unmet) return null;
  if (unmet.id === "length") return password.length < PASSWORD_MIN ? `Use at least ${PASSWORD_MIN} characters.` : `Use ${PASSWORD_MAX} characters or fewer.`;
  if (unmet.id === "letterDigit") return "Include at least one letter and one number.";
  return "The password can't be the same as the phone or email.";
}

/** Max lengths from the spec (DriverRequest). Date fields are `YYYY-MM-DD`. */
export const DRIVER_MAX: Partial<Record<DriverTextField, number>> = {
  name: 150,
  licenceNo: 60,
  licenceClass: 30,
  icCardNo: 60,
  phone: 30,
  email: 320,
  address: 500,
  emergencyContactName: 150,
  emergencyContactPhone: 30,
  remark: 500,
};
const DATE_FIELDS = ["licenceIssuedOn", "licenceExpiresOn", "dateOfBirth", "hiredOn"] as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;

export function isIsoDate(v: string) {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function driverFormFrom(d: DriverDto): DriverForm {
  const s = (v: string | undefined) => v ?? "";
  const gender = d.gender === "M" || d.gender === "F" || d.gender === "U" ? d.gender : "";
  return {
    name: s(d.name),
    licenceNo: s(d.licence?.number),
    licenceClass: s(d.licence?.licenceClass),
    licenceIssuedOn: s(d.licence?.issuedOn),
    licenceExpiresOn: s(d.licence?.expiresOn),
    icCardNo: s(d.icCardNo),
    phone: s(d.phone),
    email: s(d.email),
    address: s(d.address),
    dateOfBirth: s(d.dateOfBirth),
    emergencyContactName: s(d.emergencyContactName),
    emergencyContactPhone: s(d.emergencyContactPhone),
    hiredOn: s(d.hiredOn),
    remark: s(d.remark),
    gender,
    status: d.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
    // Passwords are never read back: the edit form starts empty ("keep the current password").
    password: "",
    confirmPassword: "",
    locale: d.locale || DEFAULT_LOCALE,
    timezone: d.timezone || DEFAULT_TIMEZONE,
  };
}

/** Context for editing a stored driver. */
export const editContext = (d: DriverDto): DriverFormContext => ({ mode: "edit", hasLogin: hasLogin(d), storedLoginPrefs: !!(d.locale || d.timezone) });

export function validateDriverForm(form: DriverForm, ctx: DriverFormContext = CREATE_CONTEXT): Errors<DriverField> {
  const e: Errors<DriverField> = {};
  if (!form.name.trim()) e.name = "Name is required.";
  for (const f of DRIVER_TEXT_FIELDS) {
    const max = DRIVER_MAX[f];
    if (max !== undefined && form[f].trim().length > max && !e[f]) e[f] = `Use ${max} characters or fewer.`;
  }
  for (const f of DATE_FIELDS) if (form[f].trim() && !isIsoDate(form[f].trim())) e[f] = "Use a valid date (YYYY-MM-DD).";
  const email = form.email.trim();
  if (email && !e.email && !EMAIL_SHAPE.test(email)) e.email = "Enter a valid email address.";
  for (const f of ["phone", "emergencyContactPhone"] as const) if (form[f].trim() && !e[f] && !PHONE_PATTERN.test(form[f].trim())) e[f] = "5–30 characters: digits, spaces, +, (, ) and - only.";
  if (!e.licenceExpiresOn && !e.licenceIssuedOn && form.licenceIssuedOn && form.licenceExpiresOn && form.licenceExpiresOn < form.licenceIssuedOn) e.licenceExpiresOn = "Expiry can't be earlier than the issue date.";
  if (contactRequired(form, ctx) && !form.phone.trim() && !form.email.trim()) {
    e.phone = "Phone number is required.";
    e.email = "Email is required.";
  }
  if (setsPassword(form, ctx)) {
    if (!form.password) e.password = "Password is required.";
    else {
      const problem = passwordProblem(form.password, form.phone, form.email);
      if (problem) e.password = problem;
    }
    if (!form.confirmPassword) e.confirmPassword = "Confirm the password.";
    else if (form.confirmPassword !== form.password) e.confirmPassword = "The passwords don't match.";
  } else if (form.confirmPassword) e.password = "Enter the new password, or clear the confirmation.";
  if (sendsLoginPrefs(form, ctx)) {
    if (!form.locale.trim()) e.locale = "Choose a language.";
    if (!form.timezone.trim()) e.timezone = "Choose a time zone.";
  }
  return e;
}

/**
 * Body for POST /drivers and PUT /drivers/{id}. PUT replaces the whole record, so the edit form starts from the
 * stored driver and every field is resent; a field the admin cleared is omitted (= cleared), never sent as "".
 * - `password` only when one is set (create; edit: typed); `confirmPassword` is never sent.
 * - `locale` / `timezone` with the login: on create, when creating a login on edit, or when the server returned them.
 * - `userId` is never sent: the backend creates the login on create, and omitting it keeps the link on edit.
 */
export function driverRequestBody(form: DriverForm, ctx: DriverFormContext = CREATE_CONTEXT): DriverRequest {
  const body: DriverRequest = { name: form.name.trim(), status: form.status };
  for (const f of DRIVER_TEXT_FIELDS) {
    if (f === "name") continue;
    const v = form[f].trim();
    if (v) body[f] = v;
  }
  if (form.gender) body.gender = form.gender;
  if (setsPassword(form, ctx) && form.password) body.password = form.password;
  if (sendsLoginPrefs(form, ctx)) {
    body.locale = form.locale.trim() || DEFAULT_LOCALE;
    body.timezone = form.timezone.trim() || DEFAULT_TIMEZONE;
  }
  return body;
}

/** True when an edit turns an ACTIVE driver INACTIVE (signs them out of the app): confirmed first. */
export const deactivates = (stored: DriverDto | undefined, form: DriverForm) => stored?.status === "ACTIVE" && form.status === "INACTIVE";

// ── Server errors (ErrorResponse.extend.errorCode / fieldErrors) ──────────────

export const RESOURCE_IN_USE_MESSAGE = "This driver has open dispatches. Reassign or cancel the dispatches before deleting the driver.";

/** Known driver error codes: the form fields they belong to, and a message when the server sends none. */
export const DRIVER_ERROR_CODES: Record<string, { fields?: DriverField[]; message: string }> = {
  PHONE_TAKEN: { fields: ["phone"], message: "Phone is already in use." },
  EMAIL_TAKEN: { fields: ["email"], message: "Email is already in use." },
  PASSWORD_POLICY: { fields: ["password"], message: "The password doesn't meet the password policy." },
  CONTACT_REQUIRED: { fields: ["phone", "email"], message: "Phone or email is required." },
  IC_CARD_TAKEN: { fields: ["icCardNo"], message: "IC card number is already used." },
  VALIDATION_FAILED: { message: "Some fields need attention." },
  FORBIDDEN: { message: "You don't have permission to do that." },
  NOT_FOUND: { message: "Driver not found. It may have been deleted." },
  RESOURCE_IN_USE: { message: RESOURCE_IN_USE_MESSAGE },
  OPERATION_NOT_ALLOWED: { message: "Not allowed: the driver is inactive, or the assignment overlaps an existing one." },
};

/** Server field names that don't match a form field one-to-one. */
const FIELD_ALIASES: Record<string, DriverField> = { "licence.number": "licenceNo", licenceNumber: "licenceNo", "licence.licenceClass": "licenceClass", "licence.issuedOn": "licenceIssuedOn", "licence.expiresOn": "licenceExpiresOn" };
const FORM_FIELDS = new Set<string>([...DRIVER_TEXT_FIELDS, "gender", "status", "password", "confirmPassword", "locale", "timezone"]);

/**
 * User-facing message for a failed driver call. RESOURCE_IN_USE always gets the dispatch explanation; otherwise the
 * server's own `msg`, falling back to the code's message, then the generic description.
 */
export function driverErrorMessage(err: unknown, fallback: (e: unknown) => string): string {
  if (!isApiError(err)) return fallback(err);
  const code = err.errorCode;
  if (code === "RESOURCE_IN_USE") return RESOURCE_IN_USE_MESSAGE;
  if (err.kind === "http" && err.message) return err.message;
  if (code && DRIVER_ERROR_CODES[code]) return DRIVER_ERROR_CODES[code].message;
  if (err.status === 404) return DRIVER_ERROR_CODES.NOT_FOUND.message;
  if (err.status === 403) return DRIVER_ERROR_CODES.FORBIDDEN.message;
  return fallback(err);
}

/** Field errors for the driver form: `fieldErrors` by name, plus the field a known error code belongs to. */
export function driverFieldErrors(err: unknown): Errors<DriverField> {
  if (!isApiError(err)) return {};
  const out: Errors<DriverField> = {};
  for (const fe of err.fieldErrors) {
    const f = FIELD_ALIASES[fe.field] ?? (FORM_FIELDS.has(fe.field) ? (fe.field as DriverField) : null);
    if (f && !out[f]) out[f] = fe.message;
  }
  const known = err.errorCode ? DRIVER_ERROR_CODES[err.errorCode] : undefined;
  for (const f of known?.fields ?? []) if (!out[f]) out[f] = err.message || known!.message;
  return out;
}

export const LICENCE_META: Record<LicenceStatus, { label: string; tone: Tone }> = {
  VALID: { label: "Valid", tone: "success" },
  EXPIRING: { label: "Expiring", tone: "warning" },
  EXPIRED: { label: "Expired", tone: "danger" },
  MISSING: { label: "Missing", tone: "neutral" },
};

/**
 * Assignment form (V10 AssignRequest {deviceId*, from?, to?, replaceCurrent?}). `from` / `to` are IST
 * datetime-local values turned into ISO instants; blank = not sent (the server uses its default).
 */
export interface AssignForm {
  deviceId: string;
  from: string;
  to: string;
  replaceCurrent: boolean;
}

export const EMPTY_ASSIGN_FORM: AssignForm = { deviceId: "", from: "", to: "", replaceCurrent: false };

/** A fresh assign form starting at `startIst` (an IST datetime-local value, normally "now"). */
export const newAssignForm = (startIst: string): AssignForm => ({ ...EMPTY_ASSIGN_FORM, from: startIst });

export function validateAssignForm(form: AssignForm): Errors<"deviceId" | "from" | "to"> {
  const e: Errors<"deviceId" | "from" | "to"> = {};
  if (!/^\d+$/.test(form.deviceId)) e.deviceId = "Choose a vehicle.";
  const from = form.from ? istInputToDate(form.from) : null;
  const to = form.to ? istInputToDate(form.to) : null;
  if (!form.from) e.from = "Choose when the assignment starts.";
  else if (!from) e.from = "Enter a valid start time.";
  if (form.to && !to) e.to = "Enter a valid end time.";
  // Without a start, the server starts the assignment now; the end must then be in the future.
  if (to && !e.to && to.getTime() <= (from ?? new Date()).getTime()) e.to = from ? "The end must be after the start." : "The end must be in the future.";
  return e;
}

/** AssignRequest: ISO UTC instants; `to: null` = open-ended. */
export function assignRequestBody(form: AssignForm): AssignDriverRequest {
  const from = form.from ? istInputToDate(form.from) : null;
  const to = form.to ? istInputToDate(form.to) : null;
  const body: AssignDriverRequest = { deviceId: Number(form.deviceId) };
  if (from) body.from = from.toISOString();
  body.to = to ? to.toISOString() : null;
  body.replaceCurrent = form.replaceCurrent;
  return body;
}

/** Only ACTIVE drivers can be assigned a vehicle (the server refuses others with OPERATION_NOT_ALLOWED). */
export const canBeAssigned = (d: Pick<DriverDto, "status"> | undefined) => d?.status === "ACTIVE";

// ── Vehicle picker (GET /vehicles/available) ─────────────────────────────────

export interface VehicleChoice {
  /** Stable key for the option list. */
  key: string;
  vehicleId: number | null;
  /** The device the assignment is made to (AssignRequest.deviceId); null when the row carries none. */
  deviceId: number | null;
  label: string;
  detail: string;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Options for the Assign Vehicle picker. A driver is assigned to a device (AssignRequest.deviceId), so each vehicle's
 * device id is read from `device.id` (VehicleDto) or a flat `deviceId`, if the server sends one. A row with neither
 * can't be assigned and is returned with deviceId null, so the picker can show it as unavailable instead of guessing.
 */
export function vehicleChoicesFrom(rows: readonly VehicleRow[]): VehicleChoice[] {
  return rows.map((v, i) => {
    const flat = v as VehicleRow & { deviceId?: unknown; vehicleId?: unknown };
    const vehicleId = num(v.id) ?? num(flat.vehicleId);
    const deviceId = num(v.device?.id) ?? num(flat.deviceId);
    const device = v.device?.name || v.device?.terminalNo || (deviceId !== null ? `Device ${deviceId}` : null);
    const model = [v.make, v.model].filter(Boolean).join(" ");
    return {
      key: vehicleId !== null ? `v${vehicleId}` : deviceId !== null ? `d${deviceId}` : `row${i}`,
      vehicleId,
      deviceId,
      label: v.vehicleNumber || device || (vehicleId !== null ? `Vehicle ${vehicleId}` : "Vehicle"),
      detail: [v.vehicleType, model, device ? `Device: ${device}` : "No device fitted"].filter(Boolean).join(" · "),
    };
  });
}

// ── Licence expiries ─────────────────────────────────────────────────────────

export type ExpiryFilter = "all" | "upcoming" | "expired";

const isExpired = (d: DriverDto) => d.licence?.status === "EXPIRED" || (typeof d.licence?.daysToExpiry === "number" && d.licence.daysToExpiry < 0);

/** Filters GET /drivers/licence-expiries rows and orders them soonest (most overdue) first. */
export function filterExpiries<T extends DriverRow>(rows: readonly T[], filter: ExpiryFilter): T[] {
  const kept = rows.filter((d) => (filter === "all" ? true : filter === "expired" ? isExpired(d) : !isExpired(d)));
  const days = (d: T) => (typeof d.licence?.daysToExpiry === "number" ? d.licence.daysToExpiry : Number.POSITIVE_INFINITY);
  return [...kept].sort((a, b) => days(a) - days(b));
}

/** "12 days", "Today", "3 days overdue". */
export function daysRemainingText(days: number | undefined | null): string {
  if (typeof days !== "number") return "—";
  if (days === 0) return "Today";
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} overdue`;
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** Active assignments in a list (the server's `active` flag; never inferred from dates). */
export const activeAssignments = (list: readonly AssignmentDto[] | undefined): AssignmentDto[] => (list ?? []).filter((a) => a.active === true);

export interface AssignmentReview {
  /** Active assignments the request would affect: the driver's own and the chosen vehicle's (other drivers). */
  conflicts: AssignmentDto[];
  /** True when replaceCurrent is set and something active would be ended — needs explicit acknowledgement. */
  replaces: boolean;
  /** True when there are conflicts but replaceCurrent is off — the server is expected to refuse (409). */
  likelyRefused: boolean;
}

/**
 * What an assignment would do, from the server's own data (driver's assignments and the chosen vehicle's
 * GET /devices/{id}/driver-assignments). V10 doesn't document whether a driver may hold several vehicles or a
 * vehicle several drivers, so nothing is prevented here: conflicts are shown, replacement must be acknowledged,
 * and the server decides.
 */
export function reviewAssignment(driverActive: readonly AssignmentDto[], deviceActive: readonly AssignmentDto[], form: AssignForm, driverId: number): AssignmentReview {
  const seen = new Set<number | string>();
  const conflicts: AssignmentDto[] = [];
  for (const a of [...driverActive, ...deviceActive]) {
    const key = a.id ?? `${a.driverId}:${a.deviceId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // The same driver already on the same vehicle is a conflict too (a duplicate assignment).
    if (a.driverId === driverId || String(a.deviceId) === form.deviceId) conflicts.push(a);
  }
  return { conflicts, replaces: form.replaceCurrent && conflicts.length > 0, likelyRefused: !form.replaceCurrent && conflicts.length > 0 };
}

/** End form (V10 EndAssignmentRequest {at?}): blank = the server ends it now. */
export function validateEndAt(at: string, assignment: AssignmentDto): string | null {
  if (!at) return null;
  const when = istInputToDate(at);
  if (!when) return "Enter a valid end time.";
  const from = assignment.assignedFrom ? new Date(assignment.assignedFrom) : null;
  if (from && !Number.isNaN(from.getTime()) && when.getTime() <= from.getTime()) return "The end must be after the assignment started.";
  return null;
}

export function endRequestBody(at: string): EndAssignmentRequest {
  const when = at ? istInputToDate(at) : null;
  return when ? { at: when.toISOString() } : {};
}

/**
 * The historical attribution RULE, as a reference: which assignment of `deviceId` was valid at `time`
 * (assignedFrom ≤ time < assignedTo; an open end counts as ongoing). Returns null when none — or more than
 * one — matches, or data is missing: an ambiguous answer is never turned into a driver.
 *
 * NOT used to label alarms in the UI: V10 doesn't document how AlertRow.driverId / driverName are resolved,
 * and the frontend never infers a driver for an alarm itself (Phase 8 report §9, backend dependency).
 */
export function assignmentAt(assignments: readonly AssignmentDto[], deviceId: number, time: string | Date): AssignmentDto | null {
  const t = new Date(time).getTime();
  if (Number.isNaN(t)) return null;
  const matches = assignments.filter((a) => {
    if (a.deviceId !== deviceId || !a.assignedFrom) return false;
    const from = new Date(a.assignedFrom).getTime();
    const to = a.assignedTo ? new Date(a.assignedTo).getTime() : Infinity;
    return !Number.isNaN(from) && !Number.isNaN(to) && from <= t && t < to;
  });
  return matches.length === 1 ? matches[0] : null;
}
