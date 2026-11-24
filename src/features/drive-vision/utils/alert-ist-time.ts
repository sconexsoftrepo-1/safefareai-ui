/**
 * Alerts & Events timestamps (GET /api/v1/alerts, /alerts/{id}, GET /alarms/ai|routine and the alert cards built on
 * them). The APIs send ISO date-times with an explicit offset ("2026-11-17T18:30:32+05:30" = 6:30:32 PM IST). The
 * offset is honoured as sent, never re-applied, and the instant is shown in Asia/Kolkata whatever the browser's own
 * time zone is. A value without an offset is read as IST wall-clock time, the fleet's time zone.
 *
 * Alerts only: the reports module has its own timestamp convention and formatter, and the generic helpers in ./format
 * are unchanged. The API value itself is never rewritten; these helpers only derive display strings and sort keys.
 */
import { formatRelative } from "./format";

export const ALERT_TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET = "+05:30";
const ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: ALERT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "+05:30" from "Z", "+05:30", "+0530" or "+05"; null for an impossible offset. */
function normalizeOffset(raw: string | undefined): string | null {
  if (!raw) return IST_OFFSET;
  if (raw.toUpperCase() === "Z") return "Z";
  const digits = raw.slice(1).replace(":", "");
  const h = Number(digits.slice(0, 2));
  const m = digits.length > 2 ? Number(digits.slice(2)) : 0;
  return h > 14 || m > 59 ? null : `${raw[0]}${pad(h)}:${pad(m)}`;
}

/** The instant (epoch ms) of an Alerts API timestamp, honouring its own offset; null when missing or invalid. */
export function alertInstant(v: string | null | undefined): number | null {
  if (typeof v !== "string") return null;
  const m = ISO.exec(v.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
  const days = mo >= 1 && mo <= 12 ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : 0;
  if (d < 1 || d > days || h > 23 || mi > 59 || s > 59) return null;
  const offset = normalizeOffset(m[8]);
  if (offset === null) return null;
  const ms = (m[7] ?? "").padEnd(3, "0").slice(0, 3);
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${pad(s)}.${ms}${offset}`);
  return Number.isNaN(t) ? null : t;
}

/** The instant as ISO UTC (for <time dateTime>), or undefined when missing or invalid. */
export function alertIso(v: string | null | undefined): string | undefined {
  const t = alertInstant(v);
  return t === null ? undefined : new Date(t).toISOString();
}

/** "17 Nov 2026, 6:30 PM" in Asia/Kolkata, or "—" when missing or invalid. */
export function formatAlertTimestamp(v: string | null | undefined): string {
  const t = alertInstant(v);
  if (t === null) return "—";
  const p = Object.fromEntries(parts.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const h = Number(p.hour) % 24;
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${h % 12 === 0 ? 12 : h % 12}:${p.minute} ${h < 12 ? "AM" : "PM"}`;
}

/** "10 h ago" (the app's usual wording, formatRelative) from the instant; "—" when missing or invalid. */
export function alertRelative(v: string | null | undefined, now: Date = new Date()): string {
  const t = alertInstant(v);
  return t === null ? "—" : formatRelative(new Date(t), now);
}
