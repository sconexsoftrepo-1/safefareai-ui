import { SCREEN_ROUTES, reachableHref, type Access } from "@/features/drive-vision/access/access-policy";
import type { MaintenanceNotification } from "@/features/drive-vision/api/maintenance";
import type { NotificationDto, NotificationPollDto, NotificationTabDto } from "@/features/drive-vision/api/types";
import { alertInstant, alertIso } from "@/features/drive-vision/utils/alert-ist-time";
import { FLEET_TIME_ZONE, dayKey, formatRelative } from "@/features/drive-vision/utils/format";
import { readSeverityCounts, resolveSeverity, type ResolvedSeverity, type SeverityCounts } from "@/features/drive-vision/utils/severity";
import { notificationLink } from "./search-model";

/**
 * The bell's panels. AI_EVENT and ALARM are the poll's tabs; ALL is GET /notifications, for every other type.
 * MAINTENANCE is the Python Vehicle / Tyre Maintenance alerts (Safe-Fare Admin and Fleet Owner only), read through
 * /api/maintenance/notifications. Those alerts have no read state anywhere, so they never count as unread.
 */
export type NotificationTab = "AI_EVENT" | "ALARM" | "MAINTENANCE" | "ALL";

export interface PollTab {
  unread: number;
  /** This tab's type only (AI_EVENT or ALARM); null when the backend build doesn't send it yet. */
  unreadBySeverity: SeverityCounts | null;
  items: NotificationDto[];
}
export interface NotificationPoll {
  /** Also counts types with no tab (SENSOR, DISPATCH, LEAVE, SWAP, SHIFT), so it can exceed the two tabs. */
  unreadTotal: number;
  /** Every unread notification by severity (sums to unreadTotal); null when not sent. Never derived from items or tabs. */
  unreadBySeverity: SeverityCounts | null;
  ai: PollTab;
  alarm: PollTab;
}

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const readTab = (t: NotificationTabDto | null | undefined): PollTab => ({
  unread: count(t?.unread),
  unreadBySeverity: readSeverityCounts(t?.unreadBySeverity),
  items: Array.isArray(t?.items) ? t.items.filter((n) => n && typeof n === "object") : [],
});

/**
 * GET /notifications/poll → what the bell shows. A missing part reads as empty, and a missing `unreadBySeverity`
 * (older backend) reads as null rather than zeros: nothing is invented. Pure: unit-tested.
 */
export function readNotificationPoll(dto: NotificationPollDto | null | undefined): NotificationPoll {
  return { unreadTotal: count(dto?.unreadTotal), unreadBySeverity: readSeverityCounts(dto?.unreadBySeverity), ai: readTab(dto?.aiEvents), alarm: readTab(dto?.alarm) };
}

/** Critical unread across every type (the global breakdown only), or null when the backend sent no breakdown. */
export function criticalUnread(poll: Pick<NotificationPoll, "unreadBySeverity">): number | null {
  return poll.unreadBySeverity ? poll.unreadBySeverity.CRITICAL : null;
}

/** The severity breakdown for the panel's summary line: the active poll tab's own counts, else the global ones. */
export function severitySummary(poll: NotificationPoll, tab: NotificationTab): { scope: string; counts: SeverityCounts } | null {
  const counts = tab === "AI_EVENT" ? poll.ai.unreadBySeverity : tab === "ALARM" ? poll.alarm.unreadBySeverity : tab === "MAINTENANCE" ? null : poll.unreadBySeverity;
  if (!counts || !Object.values(counts).some((v) => v > 0)) return null;
  return { scope: tab === "AI_EVENT" ? "AI events" : tab === "ALARM" ? "Alarms" : "All unread", counts };
}

// ── Card presentation (pure: unit-tested) ─────────────────────────────────────
// The card is built from the structured `details` (alarm notifications). `title` repeats the vehicle
// ("AP31Z0044:Not Looking Ahead…") and `body` repeats vehicle, terminal, alarm and time, so neither is shown when
// details cover them; they stay the fallback for types without details ("Alert assigned", dispatch, leave…).

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const TYPE_LABEL: Record<string, string> = { AI_EVENT: "AI Event", ALARM: "Alarm" };
const KIND_LABEL: Record<string, string> = { AI: "AI Event", ROUTINE: "Routine Alarm" };

/** First line: `details.alarmName`, else the title without a leading "<vehicle>:" prefix, else the type. */
export function notificationTitle(n: NotificationDto): string {
  const alarm = text(n.details?.alarmName);
  if (alarm) return alarm;
  const title = text(n.title);
  const device = text(n.details?.deviceName);
  if (title && device && title.toLowerCase().startsWith(`${device.toLowerCase()}:`)) return text(title.slice(device.length + 1)) ?? title;
  return title ?? (n.type ? (TYPE_LABEL[n.type] ?? n.type) : "Notification");
}

/** "AI Event" / "Routine Alarm" from `details.kind`, else from the notification type; null when neither is known. */
export function notificationKindLabel(n: NotificationDto): string | null {
  const kind = text(n.details?.kind)?.toUpperCase();
  if (kind) return KIND_LABEL[kind] ?? kind.charAt(0) + kind.slice(1).toLowerCase();
  return n.details && n.type ? (TYPE_LABEL[n.type] ?? null) : null;
}

/**
 * Second line: "AP31Z0044 · AI Event" from details (never the terminal number). Without details, the body as a
 * fallback, unless it only repeats the first line.
 */
export function notificationSubtitle(n: NotificationDto): string | null {
  const parts = [text(n.details?.deviceName), notificationKindLabel(n)].filter((p): p is string => !!p);
  if (parts.length) return parts.join(" · ");
  const body = text(n.body);
  return body && body !== notificationTitle(n) && body !== text(n.title) ? body : null;
}

const VENDOR = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const istParts = new Intl.DateTimeFormat("en-GB", { timeZone: FLEET_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const clock = (h: number, m: number) => `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;

/** "3:51 PM" on the same IST day as `now`, else "16 Nov, 3:51 PM" (year added when it differs). */
function wallClockLabel(y: number, mo: number, d: number, h: number, mi: number, now: Date): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const key = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const today = dayKey(now);
  if (key === today) return clock(h, mi);
  return `${d} ${MONTHS[mo - 1]}${String(y) === today.slice(0, 4) ? "" : ` ${y}`}, ${clock(h, mi)}`;
}

/**
 * When the event happened, shown once. `details.vendorAlarmTime` is the vendor's Indian clock as text with no zone
 * ("2026-11-17 15:51:20"), so its digits are shown as sent: no ±5:30. `details.alarmTime` is not used for display
 * (its "Z" is not a reliable UTC marker). Without a vendor time, `createdAt` (explicit offset) is shown in IST.
 */
export function notificationTime(n: NotificationDto, now: Date = new Date()): { text: string; iso?: string } | null {
  const vendor = text(n.details?.vendorAlarmTime);
  const m = vendor ? VENDOR.exec(vendor) : null;
  if (m) {
    const label = wallClockLabel(+m[1], +m[2], +m[3], +m[4], +m[5], now);
    if (label) return { text: label, iso: alertIso(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}+05:30`) };
  }
  const created = alertInstant(n.createdAt);
  if (created === null) return null;
  const p = Object.fromEntries(istParts.formatToParts(new Date(created)).map((x) => [x.type, x.value]));
  const label = wallClockLabel(+p.year, +p.month, +p.day, +p.hour % 24, +p.minute, now);
  return label ? { text: label, iso: new Date(created).toISOString() } : null;
}

/** "2 min ago" from `createdAt` (its own offset honoured), or null when it is missing or invalid. */
export function notificationAge(n: NotificationDto, now: Date = new Date()): string | null {
  const created = alertInstant(n.createdAt);
  return created === null ? null : formatRelative(new Date(created), now);
}

/**
 * The notification's severity from the shared model (backend severityName, numeric fallback). Null when it has none
 * (e.g. dispatch or leave notices, or an unclassified AI alarm): the card then shows no badge.
 */
export function notificationSeverity(n: NotificationDto): ResolvedSeverity | null {
  return resolveSeverity(n);
}

/** All tab: one list, each notification id once (first seen wins), newest `createdAt` first; undated rows last. */
export function mergeNotifications(...lists: (NotificationDto[] | null | undefined)[]): NotificationDto[] {
  const seen = new Set<number>();
  const out: { n: NotificationDto; t: number; i: number }[] = [];
  for (const list of lists)
    for (const n of list ?? []) {
      if (!n || typeof n !== "object") continue;
      if (typeof n.id === "number") {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
      }
      out.push({ n, t: alertInstant(n.createdAt) ?? Number.NEGATIVE_INFINITY, i: out.length });
    }
  return out.sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.n);
}

/** Where a notification opens, or null when the user can't open it: the alert it names, else its reference. */
export function notificationHref(access: Access, n: NotificationDto): string | null {
  const alarmId = n.details?.alarmId;
  if (typeof alarmId === "number" && Number.isSafeInteger(alarmId) && alarmId > 0) return reachableHref(access, `/drive-vision/alerts?kind=incidents&alarm=${alarmId}`);
  return notificationLink(access, n.refType, n.refId);
}

/**
 * Where a maintenance notification opens: the vehicle's Maintenance Alerts tab in the Vehicles drawer, found by
 * vehicle number in the user's own tenant (the page says so when the vehicle isn't there). Null when the user can't
 * open the Vehicles screen.
 */
export function maintenanceNotificationHref(access: Access, n: Pick<MaintenanceNotification, "vehicleNumber" | "id">): string | null {
  const q = new URLSearchParams({ vehicleNumber: n.vehicleNumber, tab: "alerts", alert: n.id });
  return reachableHref(access, `${SCREEN_ROUTES.vehicleRegistry}?${q.toString()}`);
}

/**
 * Maintenance alerts have no read / unread state: the Python APIs offer none, and the Safe-Fare notification
 * service only stores read state for its own notifications. So they add nothing to the unread badge, have no
 * Mark read buttons, and Mark all read never runs on the Maintenance tab.
 */
export const MAINTENANCE_HAS_READ_STATE = false;
