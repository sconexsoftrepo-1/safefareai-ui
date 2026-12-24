import type { DeviceDto, ExportDto, ExportRequest, RecordingDto } from "@/features/drive-vision/api/types";
import { GPS_VIDEO_FORMAT_H264 } from "../monitoring/gps-video";

/** Recording calendar / list / export helpers (fleet days are IST). Pure: unit-tested. */

const IST_OFFSET_MS = 5.5 * 3_600_000;
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD of the IST day containing `date`. */
export function istDayKey(date: Date): string {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** [from, to) of an IST calendar day as ISO instants. */
export function istDayRange(key: string): { from: string; to: string } {
  const [y, m, d] = key.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d) - IST_OFFSET_MS;
  return { from: new Date(start).toISOString(), to: new Date(start + DAY).toISOString() };
}

/**
 * Day keys from GET /devices/{id}/recording-calendar. The response is a list of integers; reading
 * them as days of the requested month is an assumption (undocumented) — anything outside 1..days
 * in that month is ignored rather than guessed at.
 */
export function calendarDayKeys(month: string, days: unknown): Set<string> {
  const [y, m] = month.split("-").map(Number);
  const inMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = new Set<string>();
  if (!Array.isArray(days)) return out;
  for (const d of days) if (typeof d === "number" && Number.isInteger(d) && d >= 1 && d <= inMonth) out.add(`${month}-${pad(d)}`);
  return out;
}

/** Channels to offer: the device's `cameraLines` when valid, else 1..cameraCount. API range is 1–16. */
export function channelOptions(device: Pick<DeviceDto, "cameraLines" | "cameraCount"> | undefined): number[] {
  const valid = (c: unknown): c is number => typeof c === "number" && Number.isInteger(c) && c >= 1 && c <= 16;
  const lines = Array.isArray(device?.cameraLines) ? [...new Set(device!.cameraLines.filter(valid))].sort((a, b) => a - b) : [];
  if (lines.length > 0) return lines;
  const count = device?.cameraCount;
  return typeof count === "number" && Number.isInteger(count) && count > 0 ? Array.from({ length: Math.min(count, 16) }, (_, i) => i + 1) : [];
}

/** ExportRequest for one recording segment, or null when it lacks what the API requires. */
export function exportRequestFor(rec: RecordingDto, deviceId: number): ExportRequest | null {
  const ch = rec.channel;
  if (typeof ch !== "number" || !Number.isInteger(ch) || ch < 1 || ch > 16) return null;
  const from = rec.beginTime ? Date.parse(rec.beginTime) : NaN;
  const to = rec.endTime ? Date.parse(rec.endTime) : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
  const req: ExportRequest = { deviceId, channel: ch, from: rec.beginTime!, to: rec.endTime! };
  // The recording's own codes, sent only when they are in the API's documented ranges (dataType 0–2, streamType 1–2).
  if (typeof rec.dataType === "number" && Number.isInteger(rec.dataType) && rec.dataType >= 0 && rec.dataType <= 2) req.dataType = rec.dataType;
  if (typeof rec.streamType === "number" && Number.isInteger(rec.streamType) && rec.streamType >= 1 && rec.streamType <= 2) req.streamType = rec.streamType;
  return req;
}

const STAMP = /^(\d{4})[-/](\d{2})[-/](\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;
/** Already in the vendor's own YYYYMMDDHHmmss form. */
const COMPACT = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/;

/** "Z" → 0, "+05:30" / "+0530" → 5.5 h, "-04:00" → -4 h (in ms). */
function zoneOffsetMs(zone: string): number {
  if (/^z$/i.test(zone)) return 0;
  const sign = zone[0] === "-" ? -1 : 1;
  const digits = zone.slice(1).replace(":", "");
  return sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * 60_000;
}

/**
 * A recordings-API timestamp as the vendor player's YYYYMMDDHHmmss, in IST (the devices' clock zone; the vendor's
 * player sends these digits to the device unchanged). With an offset, the same instant is written in IST, so
 * "+05:30" keeps its digits and "Z" / "+08:00" are moved to IST, never to UTC. Without an offset, or in the vendor's
 * compact YYYYMMDDHHmmss form, the digits are already device time and are kept as they are. Also accepts
 * "YYYY/MM/DD HH:mm:ss". Null when the value isn't a date-time.
 */
export function vendorTime(value: string | undefined | null): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  const m = STAMP.exec(text) ?? COMPACT.exec(text);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = "00", zone] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  const check = new Date(utc);
  if (check.getUTCMonth() !== +mo - 1 || check.getUTCDate() !== +d || +h > 23 || +mi > 59 || +s > 59) return null;
  if (!zone) return `${y}${mo}${d}${h}${mi}${s}`;
  const t = new Date(utc - zoneOffsetMs(zone) + IST_OFFSET_MS);
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}`;
}

export interface RecordingPlayback {
  channel: number;
  begintime: string;
  endtime: string;
  datatype: number;
  codetype: number;
  videoFormat: number;
}

/**
 * The vendor player's per-segment parameters for one recording, or null when it lacks a valid channel or times.
 * `dataType`/`streamType` are passed through; when missing they fall back to the vendor's live-view defaults
 * (0 = audio+video, 1 = main stream). `videoFormat` falls back to 98 (H264).
 */
export function playbackFor(rec: RecordingDto): RecordingPlayback | null {
  const ch = rec.channel;
  if (typeof ch !== "number" || !Number.isInteger(ch) || ch < 1 || ch > 16) return null;
  const begintime = vendorTime(rec.beginTime);
  const endtime = vendorTime(rec.endTime);
  if (!begintime || !endtime || endtime <= begintime) return null;
  const int = (v: unknown, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : fallback);
  return { channel: ch, begintime, endtime, datatype: int(rec.dataType, 0), codetype: int(rec.streamType, 1), videoFormat: int(rec.videoFormat, GPS_VIDEO_FORMAT_H264) };
}

/** A unique `apiName` for one playback request. */
export function playbackApiName(deviceId: number, now: number, rand: string): string {
  return `safefare-rec-${deviceId}-${now}-${rand}`;
}

// ── Clip exports ────────────────────────────────────────────────────────────

/** How often an uploading export is re-read (GET /video/exports/{id}), and when the page stops trying. */
export const EXPORT_POLL_MS = 7_000;
export const EXPORT_POLL_LIMIT_MS = 20 * 60_000;

export type ExportPhase = "pending" | "ready" | "failed" | "other";

/**
 * READY → ready, FAILED → failed, UPLOADING (and the earlier REQUESTED / PENDING / PROCESSING / QUEUED) → pending.
 * Anything else is shown as the server wrote it and isn't polled.
 */
export function exportPhase(status: string | null | undefined): ExportPhase {
  const s = (status ?? "").trim().toUpperCase();
  if (s === "READY") return "ready";
  if (s === "FAILED" || s === "ERROR") return "failed";
  if (["UPLOADING", "REQUESTED", "PENDING", "PROCESSING", "QUEUED"].includes(s)) return "pending";
  return "other";
}

/** Badge label: Uploading / Ready / Failed, or the raw value. */
export function exportStatusLabel(status: string | null | undefined): string {
  const phase = exportPhase(status);
  if (phase === "ready") return "Ready";
  if (phase === "failed") return "Failed";
  if ((status ?? "").trim().toUpperCase() === "UPLOADING") return "Uploading";
  return status?.trim() || "No status";
}

const istParts = (value: string | undefined) => {
  const ms = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + IST_OFFSET_MS);
  return { day: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, hm: `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}` };
};

/** File name without extension: vehicle_YYYY-MM-DD_HHmm-HHmm_chN (IST), safe on every OS. */
export function clipFileBase(vehicle: string | undefined, job: Pick<ExportDto, "id" | "channel" | "startTime" | "endTime">): string {
  const name = (vehicle ?? "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "vehicle";
  const from = istParts(job.startTime);
  const to = istParts(job.endTime);
  const when = from ? `${from.day}_${from.hm}${to ? `-${to.hm}` : ""}` : `clip-${job.id ?? "export"}`;
  return `${name}_${when}${typeof job.channel === "number" ? `_ch${job.channel}` : ""}`;
}

/** True when an export job covers exactly this request (same channel and instants), used to block a duplicate. */
export function sameSegment(job: Pick<ExportDto, "channel" | "startTime" | "endTime">, req: Pick<ExportRequest, "channel" | "from" | "to">): boolean {
  const eq = (a: string | undefined, b: string) => !!a && Date.parse(a) === Date.parse(b);
  return job.channel === req.channel && eq(job.startTime, req.from) && eq(job.endTime, req.to);
}
