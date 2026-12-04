import type { jsPDF as JsPdfDoc } from "jspdf";
import type { CellHookData, UserOptions } from "jspdf-autotable";
import type { TripReportDto } from "@/features/drive-vision/api/types-trip-report";
import { googleStaticMapsConfig, type GoogleMapsConfig } from "../map/google-maps-config";
import { buildReportDocument, cellText, type Block, type Card, type ReportDocument, type SectionContext } from "./trip-report-sections";
import { tripReportFileName } from "./trip-reports-model";
import { MAP_COLORS, MapImageError, STATIC_MAP_SIZE, fetchStaticMapImage, googleMapsAreaLink, mapFailureText, staticMapUrl, type RouteMapPlan, type StaticMapType } from "./trip-route-map";

/**
 * Draws the trip report (trip-report-sections.ts) as a branded A4 portrait PDF with jsPDF + AutoTable, loaded only
 * when the user clicks Download PDF. The route map is a Google Maps Static API PNG fetched by the browser and embedded
 * as an image (no screenshot); without it the report says why and shows no route geometry.
 *
 * Layout rules: a section heading is never left at the bottom of a page (it needs room for content below it);
 * tables repeat their header and don't split rows; every page has the running header and "Page X of Y".
 */

type RGB = [number, number, number];
const NAVY: RGB = [0x24, 0x34, 0x51];
const CORAL: RGB = [0xf5, 0x66, 0x45];
const MIST: RGB = [0xf4, 0xf7, 0xfb];
const WHITE: RGB = [0xff, 0xff, 0xff];
const MUTED: RGB = [0x5b, 0x67, 0x7d];
const LINE: RGB = [0xdd, 0xe3, 0xec];
const WARN_BG: RGB = [0xfe, 0xee, 0xe9];
const hex = (h: string): RGB => [parseInt(h.slice(-6, -4), 16), parseInt(h.slice(-4, -2), 16), parseInt(h.slice(-2), 16)];
const NAMED: Record<string, RGB> = { green: [0x2e, 0x9e, 0x4f], red: [0xd9, 0x3b, 0x2f], purple: [0x7b, 0x4f, 0xb8] };
const markerRgb = (c: string): RGB => NAMED[c] ?? hex(c);

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;
const TOP = 22;
const BOTTOM = 17;
const MAP_H = (CONTENT_W * STATIC_MAP_SIZE.height) / STATIC_MAP_SIZE.width;

type AutoTable = (doc: JsPdfDoc, options: UserOptions) => void;
export interface PdfLibs {
  jsPDF: new (options?: { orientation?: "portrait"; unit?: "mm"; format?: "a4"; compress?: boolean }) => JsPdfDoc;
  autoTable: AutoTable;
}

/** The map image for the PDF: PNG bytes, or the reason there is none. */
export type MapImage = { bytes: Uint8Array } | { error: unknown };

// ── Text safety ──────────────────────────────────────────────────────────────

const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const REPLACE: Record<string, string> = { "≤": "<=", "≥": ">=", "→": "to", "←": "<-", "₹": "Rs ", "×": "x", "−": "-", " ": " " };

/**
 * Text as the PDF draws it: control characters and line breaks become spaces, a few symbols get ASCII equivalents,
 * anything the standard fonts (WinAnsi) can't encode becomes "?". jsPDF writes escaped PDF strings, so data can't
 * inject document syntax.
 */
export function pdfText(value: unknown): string {
  const s = typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
  let out = "";
  for (const ch of s.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if (code < 0x20 || code === 0x7f || (code >= 0x80 && code < 0xa0)) out += " ";
    else if (code <= 0xff || WIN_ANSI_EXTRA.has(ch)) out += ch;
    else out += "?";
  }
  return out.replace(/ {2,}/g, " ").trim();
}

// ── Drawing helpers ──────────────────────────────────────────────────────────

interface Ctx {
  doc: JsPdfDoc;
  autoTable: AutoTable;
  y: number;
  mapImage: MapImage | null;
  mapType: StaticMapType;
}

const lastY = (doc: JsPdfDoc) => (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? TOP;
const room = (c: Ctx) => PAGE_H - BOTTOM - c.y;

function ensure(c: Ctx, height: number) {
  if (height > room(c)) {
    c.doc.addPage();
    c.y = TOP;
  }
}

function font(c: Ctx, style: "normal" | "bold", size: number, color: RGB) {
  c.doc.setFont("helvetica", style);
  c.doc.setFontSize(size);
  c.doc.setTextColor(...color);
}

function titleBlock(c: Ctx, d: ReportDocument) {
  const { doc } = c;
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, PAGE_W, 30, "F");
  doc.setFillColor(...CORAL);
  doc.rect(0, 30, PAGE_W, 1.4, "F");
  font(c, "bold", 8, CORAL);
  doc.text("FLEET OPERATIONS REPORT", MARGIN, 10);
  font(c, "bold", 17, WHITE);
  doc.text(pdfText(d.header.title), MARGIN, 19);
  font(c, "normal", 8.6, [0xc9, 0xd3, 0xe3]);
  doc.text(pdfText(`Generated ${d.header.generatedAt} IST`), MARGIN, 25.5);
  doc.text("All times in IST (Asia/Kolkata)", PAGE_W - MARGIN, 25.5, { align: "right" });

  // Identity strip: each value appears only here.
  const cells: [string, string][] = [
    [d.header.labels?.id ?? "Trip ID", d.header.tripId],
    ["Vehicle", d.header.vehicle],
    ["Driver", d.header.driver],
    [d.header.labels?.period ?? "Trip period", d.header.period],
  ];
  const widths = [24, 42, 46, CONTENT_W - 24 - 42 - 46];
  let x = MARGIN;
  const y = 36;
  font(c, "bold", 9.4, NAVY);
  const lines = cells.map(([, v], i) => doc.splitTextToSize(pdfText(v), widths[i] - 6) as string[]);
  const h = 9 + Math.max(...lines.map((l) => l.length)) * 4.2;
  doc.setFillColor(...MIST);
  doc.setDrawColor(...LINE);
  doc.roundedRect(MARGIN, y, CONTENT_W, h, 1.8, 1.8, "FD");
  cells.forEach(([k], i) => {
    if (i > 0) {
      doc.setDrawColor(...LINE);
      doc.line(x, y + 2.5, x, y + h - 2.5);
    }
    font(c, "normal", 7, MUTED);
    doc.text(k.toUpperCase(), x + 3, y + 5.2);
    font(c, "bold", 9.4, NAVY);
    doc.text(lines[i], x + 3, y + 10);
    x += widths[i];
  });
  c.y = y + h + 7;
}

function sectionHeading(c: Ctx, letter: string, title: string, firstBlock: Block | undefined) {
  // Keep the heading with the start of its content (the map needs its full height).
  const need = firstBlock?.kind === "map" ? 16 + MAP_H + 18 : firstBlock?.kind === "cards" ? 42 : 36;
  ensure(c, need);
  const { doc } = c;
  doc.setFillColor(...CORAL);
  doc.roundedRect(MARGIN, c.y, 7, 7, 1.2, 1.2, "F");
  font(c, "bold", 9.5, WHITE);
  doc.text(letter, MARGIN + 3.5, c.y + 5, { align: "center" });
  font(c, "bold", 12.5, NAVY);
  doc.text(pdfText(title), MARGIN + 10, c.y + 5.3);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(MARGIN + 10 + doc.getTextWidth(pdfText(title)) + 3, c.y + 3.6, PAGE_W - MARGIN, c.y + 3.6);
  c.y += 11;
}

function cardRow(c: Ctx, items: Card[]) {
  const { doc } = c;
  const perRow = items.length === 4 || items.length >= 7 ? 4 : Math.min(3, items.length);
  const gap = 3;
  const w = (CONTENT_W - gap * (perRow - 1)) / perRow;
  for (let i = 0; i < items.length; i += perRow) {
    const row = items.slice(i, i + perRow);
    font(c, "bold", 12.5, NAVY);
    const valueLines = row.map((it) => doc.splitTextToSize(pdfText(it.value), w - 7) as string[]);
    const h = 12 + Math.max(...valueLines.map((l) => l.length)) * 5.2 + (row.some((r) => r.sub) ? 4 : 0);
    ensure(c, h + gap);
    row.forEach((it, j) => {
      const x = MARGIN + j * (w + gap);
      doc.setFillColor(...MIST);
      doc.roundedRect(x, c.y, w, h, 1.8, 1.8, "F");
      doc.setFillColor(...CORAL);
      doc.rect(x, c.y + 2.5, 0.9, h - 5, "F");
      font(c, "normal", 7.2, MUTED);
      doc.text(pdfText(it.label).toUpperCase(), x + 3.5, c.y + 5.2, { maxWidth: w - 6 });
      font(c, "bold", 12.5, NAVY);
      doc.text(valueLines[j], x + 3.5, c.y + 11.6);
      if (it.sub) {
        font(c, "normal", 7.4, MUTED);
        doc.text(pdfText(it.sub), x + 3.5, c.y + 11.6 + valueLines[j].length * 5.2, { maxWidth: w - 6 });
      }
    });
    c.y += h + gap;
  }
  c.y += 1.5;
}

const tableBase = (c: Ctx): UserOptions => ({
  startY: c.y,
  margin: { left: MARGIN, right: MARGIN, top: TOP + 2, bottom: BOTTOM },
  theme: "grid",
  styles: { font: "helvetica", fontSize: 8, cellPadding: { top: 1.7, bottom: 1.7, left: 2, right: 2 }, textColor: NAVY, overflow: "linebreak", lineColor: LINE, lineWidth: 0.15, valign: "top" },
  headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold", fontSize: 7.8 },
  alternateRowStyles: { fillColor: MIST },
  showHead: "everyPage",
  rowPageBreak: "avoid",
});

function fieldsTable(c: Ctx, rows: [string, string][]) {
  const body: string[][] = [];
  for (let i = 0; i < rows.length; i += 2) {
    const [a, b] = [rows[i], rows[i + 1]];
    body.push([pdfText(a[0]), pdfText(a[1]), b ? pdfText(b[0]) : "", b ? pdfText(b[1]) : ""]);
  }
  const base = tableBase(c);
  c.autoTable(c.doc, {
    ...base,
    theme: "plain",
    styles: { ...base.styles, fontSize: 8.6, lineWidth: 0 },
    columnStyles: { 0: { textColor: MUTED, cellWidth: 38 }, 1: { fontStyle: "bold", cellWidth: CONTENT_W / 2 - 38 }, 2: { textColor: MUTED, cellWidth: 38 }, 3: { fontStyle: "bold", cellWidth: CONTENT_W / 2 - 38 } },
    alternateRowStyles: {},
    didDrawCell: (h: CellHookData) => {
      if (h.column.index === 3 || (h.column.index === 1 && !body[h.row.index][2])) {
        c.doc.setDrawColor(...LINE);
        c.doc.setLineWidth(0.15);
        c.doc.line(MARGIN, h.cell.y + h.cell.height, PAGE_W - MARGIN, h.cell.y + h.cell.height);
      }
    },
    body,
  });
  c.y = lastY(c.doc) + 4;
}

function subTitle(c: Ctx, title: string) {
  ensure(c, 22);
  font(c, "bold", 9.6, NAVY);
  c.doc.text(pdfText(title), MARGIN, c.y + 3.6);
  c.y += 6;
}

function dataTable(c: Ctx, b: Extract<Block, { kind: "table" }>) {
  if (b.title) subTitle(c, b.title);
  const links = new Map<string, string>();
  const body = b.rows.map((row, r) =>
    row.map((cell, col) => {
      if (typeof cell !== "string") links.set(`${r}:${col}`, cell.url);
      return pdfText(cellText(cell));
    })
  );
  const wide = b.columns.length > 7;
  const columnStyles = Object.fromEntries(
    b.columns.map((name, i) => [
      i,
      b.widths?.[i]
        ? { cellWidth: b.widths[i] }
        : { minCellWidth: /^(time|start|end|begin|captured|alert time|period start|period end)$/i.test(name) ? (wide ? 21 : 24) : /^(event|location|stop|geofence|status)$/i.test(name) ? 22 : 10 },
    ])
  );
  const base = tableBase(c);
  c.autoTable(c.doc, {
    ...base,
    styles: { ...base.styles, fontSize: wide ? 7 : 8 },
    columnStyles,
    head: [b.columns.map(pdfText)],
    body,
    didParseCell: (h: CellHookData) => {
      if (h.section === "body" && links.has(`${h.row.index}:${h.column.index}`)) {
        h.cell.styles.textColor = CORAL;
        h.cell.styles.fontStyle = "bold";
      }
    },
    didDrawCell: (h: CellHookData) => {
      const url = h.section === "body" ? links.get(`${h.row.index}:${h.column.index}`) : undefined;
      if (url) c.doc.link(h.cell.x, h.cell.y, h.cell.width, h.cell.height, { url });
    },
  });
  c.y = lastY(c.doc) + 2;
  if (b.note) paragraph(c, b.note, 7.4, MUTED);
  c.y += 2.5;
}

function paragraph(c: Ctx, text: string, size: number, color: RGB) {
  font(c, "normal", size, color);
  const lines = c.doc.splitTextToSize(pdfText(text), CONTENT_W) as string[];
  const lh = size * 0.45;
  for (const line of lines) {
    ensure(c, lh + 1);
    c.doc.text(line, MARGIN, c.y + lh);
    c.y += lh;
  }
  c.y += 1.5;
}

function note(c: Ctx, text: string, tone: "info" | "warning") {
  const { doc } = c;
  font(c, tone === "warning" ? "bold" : "normal", 8.2, NAVY);
  const lines = doc.splitTextToSize(pdfText(text), CONTENT_W - 8) as string[];
  const h = lines.length * 3.8 + 4.2;
  ensure(c, h + 2);
  doc.setFillColor(...(tone === "warning" ? WARN_BG : MIST));
  doc.rect(MARGIN, c.y, CONTENT_W, h, "F");
  doc.setFillColor(...(tone === "warning" ? CORAL : NAVY));
  doc.rect(MARGIN, c.y, 1, h, "F");
  font(c, tone === "warning" ? "bold" : "normal", 8.2, NAVY);
  lines.forEach((line, i) => doc.text(line, MARGIN + 4, c.y + 4.6 + i * 3.8));
  c.y += h + 3;
}

function bars(c: Ctx, b: Extract<Block, { kind: "bars" }>) {
  subTitle(c, b.title);
  const { doc } = c;
  const labelW = 34;
  const valueW = 36;
  const trackW = CONTENT_W - labelW - valueW - 4;
  for (const it of b.items) {
    ensure(c, 7);
    font(c, "normal", 8.2, NAVY);
    doc.text(pdfText(it.label), MARGIN, c.y + 4, { maxWidth: labelW - 2 });
    doc.setFillColor(...MIST);
    doc.roundedRect(MARGIN + labelW, c.y + 1, trackW, 4, 1, 1, "F");
    if (it.percent !== null) {
      const w = Math.max(0, Math.min(100, it.percent)) * (trackW / 100);
      if (w > 0.3) {
        doc.setFillColor(...CORAL);
        doc.roundedRect(MARGIN + labelW, c.y + 1, w, 4, 1, 1, "F");
      }
    }
    font(c, "bold", 8.2, NAVY);
    doc.text(pdfText(it.value), PAGE_W - MARGIN, c.y + 4, { align: "right" });
    c.y += 6.5;
  }
  c.y += 3;
}

function scorePanel(c: Ctx, b: Extract<Block, { kind: "score" }>) {
  const { doc } = c;
  const h = 34;
  ensure(c, h + 4);
  const panelW = 56;
  doc.setFillColor(...NAVY);
  doc.roundedRect(MARGIN, c.y, panelW, h, 2, 2, "F");
  font(c, "normal", 7.2, [0xc9, 0xd3, 0xe3]);
  doc.text("SAFETY SCORE (SERVER)", MARGIN + 4, c.y + 6);
  font(c, "bold", 24, WHITE);
  doc.text(pdfText(b.score === "—" ? "Not reported" : b.score), MARGIN + 4, c.y + 18, { maxWidth: panelW - 8 });
  font(c, "bold", 9, CORAL);
  doc.text(pdfText([b.grade !== "—" ? `Grade ${b.grade}` : null, b.rating !== "—" ? b.rating : null].filter(Boolean).join(" · ") || "Grade not reported"), MARGIN + 4, c.y + 27, { maxWidth: panelW - 8 });
  // Supporting counts to the right.
  const x0 = MARGIN + panelW + 3;
  const w = (CONTENT_W - panelW - 3 - 3) / 2;
  b.items.slice(0, 4).forEach((it, i) => {
    const x = x0 + (i % 2) * (w + 3);
    const y = c.y + Math.floor(i / 2) * 17.5;
    doc.setFillColor(...MIST);
    doc.roundedRect(x, y, w, 16, 1.6, 1.6, "F");
    font(c, "normal", 7.2, MUTED);
    doc.text(pdfText(it.label).toUpperCase(), x + 3.5, y + 5.5);
    font(c, "bold", 12, NAVY);
    doc.text(pdfText(it.value), x + 3.5, y + 12.5);
  });
  c.y += h + 5;
}

function legendItem(c: Ctx, x: number, y: number, color: RGB, label: string, glyph: string | null, line = false) {
  const { doc } = c;
  if (line) {
    doc.setDrawColor(...color);
    doc.setLineWidth(1.1);
    doc.line(x, y, x + 6, y);
    doc.setLineWidth(0.2);
  } else {
    doc.setFillColor(...color);
    doc.circle(x + 2, y, 1.9, "F");
    if (glyph) {
      font(c, "bold", 5.6, WHITE);
      doc.text(glyph, x + 2, y + 0.9, { align: "center" });
    }
  }
  font(c, "normal", 7.6, NAVY);
  doc.text(label, x + (line ? 7.5 : 5), y + 1);
  return x + (line ? 7.5 : 5) + doc.getTextWidth(label) + 5;
}

function mapBlock(c: Ctx, b: Extract<Block, { kind: "map" }>) {
  const { doc } = c;
  const plan: RouteMapPlan | null = b.plan;
  const img = c.mapImage && "bytes" in c.mapImage ? c.mapImage.bytes : null;
  if (!plan) {
    note(c, b.unavailable ?? "GPS route data is unavailable for this trip.", "info");
    return;
  }
  ensure(c, MAP_H + 18);
  if (img) {
    doc.addImage(img, "PNG", MARGIN, c.y, CONTENT_W, MAP_H, "route-map", "FAST");
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.rect(MARGIN, c.y, CONTENT_W, MAP_H);
    c.y += MAP_H + 3;
  } else {
    const h = 30;
    doc.setFillColor(...MIST);
    doc.setDrawColor(...LINE);
    doc.roundedRect(MARGIN, c.y, CONTENT_W, h, 2, 2, "FD");
    font(c, "bold", 9.5, NAVY);
    doc.text("Route map not included", MARGIN + 5, c.y + 9);
    font(c, "normal", 8.2, MUTED);
    const reason = c.mapImage && "error" in c.mapImage ? mapFailureText(c.mapImage.error) : mapFailureText(new MapImageError("disabled", ""));
    doc.text(doc.splitTextToSize(pdfText(`${reason} The recorded GPS points are summarised below; the area can be opened in Google Maps.`), CONTENT_W - 10) as string[], MARGIN + 5, c.y + 15);
    c.y += h + 3;
  }
  // Legend for what the image actually shows (none without an image).
  if (img) {
    let x = MARGIN;
    const ly = c.y + 2;
    x = legendItem(c, x, ly, hex(MAP_COLORS.route), "Recorded GPS route", null, true);
    x = legendItem(c, x, ly, markerRgb(MAP_COLORS.start), "Start", "S");
    x = legendItem(c, x, ly, markerRgb(MAP_COLORS.end), "Destination", "E");
    if (plan.stops.length) x = legendItem(c, x, ly, markerRgb(MAP_COLORS.stop), "Stop", null);
    if (plan.incidents.length) legendItem(c, x, ly, hex(MAP_COLORS.incident), "Incident (numbered as in the event list)", "1");
    c.y += 6;
  }
  font(c, "normal", 7.2, MUTED);
  if (img) doc.text("Map image: Google Maps Static API · Map data © Google (attribution shown on the image)", MARGIN, c.y + 2);
  font(c, "bold", 7.6, CORAL);
  const linkText = "Open this area in Google Maps";
  doc.textWithLink(linkText, PAGE_W - MARGIN - doc.getTextWidth(linkText), c.y + 2, { url: googleMapsAreaLink(plan, c.mapType) });
  c.y += 6;
}

function runningHeaderAndFooter(doc: JsPdfDoc, d: ReportDocument) {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (p > 1) {
      doc.setFillColor(...NAVY);
      doc.rect(0, 0, PAGE_W, 14, "F");
      doc.setFillColor(...CORAL);
      doc.rect(0, 14, PAGE_W, 0.8, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...WHITE);
      doc.text(pdfText(d.header.title), MARGIN, 9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(0xc9, 0xd3, 0xe3);
      doc.text(pdfText(`${d.header.labels?.subject ?? "Trip"} ${d.header.tripId} · ${d.header.vehicle}`), PAGE_W - MARGIN, 9, { align: "right" });
    }
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, PAGE_H - 11, PAGE_W - MARGIN, PAGE_H - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...MUTED);
    doc.text(pdfText(`SafeFare AI · Confidential · Generated ${d.header.generatedAt} IST`), MARGIN, PAGE_H - 6.5);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - MARGIN, PAGE_H - 6.5, { align: "right" });
  }
}

/** Renders a report document into a new jsPDF document. */
export function renderTripReportPdf(d: ReportDocument, libs: PdfLibs, mapImage: MapImage | null = null, mapType: StaticMapType = "roadmap"): JsPdfDoc {
  const doc = new libs.jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: pdfText(`${d.header.title} ${d.header.tripId}`), subject: `${d.header.labels?.subject ?? "Trip"} report`, creator: "SafeFare AI" });
  const c: Ctx = { doc, autoTable: libs.autoTable, y: TOP, mapImage, mapType };
  titleBlock(c, d);
  for (const s of d.sections) {
    sectionHeading(c, s.letter, s.title, s.blocks[0]);
    for (const b of s.blocks) {
      if (b.kind === "cards") cardRow(c, b.items);
      else if (b.kind === "fields") fieldsTable(c, b.rows);
      else if (b.kind === "table") dataTable(c, b);
      else if (b.kind === "note") note(c, b.text, b.tone);
      else if (b.kind === "map") mapBlock(c, b);
      else if (b.kind === "bars") bars(c, b);
      else if (b.kind === "score") scorePanel(c, b);
      else if (b.text) {
        subTitle(c, b.label);
        paragraph(c, b.text, 8.4, NAVY);
      } else subTitle(c, b.label);
    }
    c.y += 4;
  }
  runningHeaderAndFooter(doc, d);
  return doc;
}

/** Throws unless the bytes form a complete PDF. */
export function assertCompletePdf(bytes: ArrayBuffer) {
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 5));
  const tail = new TextDecoder("latin1").decode(bytes.slice(Math.max(0, bytes.byteLength - 32)));
  if (bytes.byteLength < 1000 || head !== "%PDF-" || !tail.includes("%%EOF")) throw new Error("The generated PDF was incomplete.");
}

export async function loadPdfLibs(): Promise<PdfLibs> {
  const [{ jsPDF }, autoTableModule] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  return { jsPDF, autoTable: autoTableModule.autoTable as AutoTable };
}

/**
 * The route map image for a document: requested only when Google Maps is enabled with a Static Maps key and the
 * report has a drawable route. Never rejects; failures come back as `{ error }` for the PDF to explain.
 */
export async function routeMapImage(d: ReportDocument, opts: { mapType?: StaticMapType; config?: GoogleMapsConfig; fetchImpl?: typeof fetch } = {}): Promise<MapImage | null> {
  if (!d.map) return null;
  const config = opts.config ?? googleStaticMapsConfig();
  if (!config.enabled) return { error: new MapImageError("disabled", "Static maps disabled") };
  try {
    return { bytes: await fetchStaticMapImage(staticMapUrl(d.map, { key: config.apiKey, mapType: opts.mapType }), opts.fetchImpl) };
  } catch (error) {
    return { error };
  }
}

export interface DownloadOptions {
  ctx?: SectionContext;
  libs?: PdfLibs;
  mapType?: StaticMapType;
  config?: GoogleMapsConfig;
  fetchImpl?: typeof fetch;
}

/**
 * Builds the PDF for one report (with the route map when available) and triggers the download. Rejects, downloading
 * nothing, if the PDF can't be built completely. A missing map doesn't fail the download; it's explained inside.
 */
export async function downloadTripReportPdf(report: TripReportDto, tripId: number, opts: DownloadOptions = {}): Promise<{ name: string; map: "embedded" | "not-included" | "no-route"; mapMessage: string | null }> {
  if (typeof window === "undefined") throw new Error("PDFs can only be generated in the browser.");
  return downloadReportDocumentPdf(buildReportDocument(report, opts.ctx), tripReportFileName(report, tripId), opts);
}

/** Renders any report document (single-trip or master trip) to a PDF and triggers the download under `name`. */
export async function downloadReportDocumentPdf(d: ReportDocument, name: string, opts: DownloadOptions = {}): Promise<{ name: string; map: "embedded" | "not-included" | "no-route"; mapMessage: string | null }> {
  if (typeof window === "undefined") throw new Error("PDFs can only be generated in the browser.");
  const [libs, mapImage] = await Promise.all([opts.libs ?? loadPdfLibs(), routeMapImage(d, opts)]);
  const doc = renderTripReportPdf(d, libs, mapImage, opts.mapType ?? "roadmap");
  const bytes = doc.output("arraybuffer");
  assertCompletePdf(bytes);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  const map = !d.map ? "no-route" : mapImage && "bytes" in mapImage ? "embedded" : "not-included";
  return { name, map, mapMessage: map === "not-included" && mapImage && "error" in mapImage ? mapFailureText(mapImage.error) : null };
}
