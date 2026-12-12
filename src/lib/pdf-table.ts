import PDFDocument from "pdfkit";
import { formatAmount, isAmount, type ReportTable } from "@/lib/report-table";

/** Built-in PDF fonts cover Latin text only: other scripts (e.g. Urdu) are shown as "?" rather than as broken glyphs. */
export function pdfSafe(s: string): string {
  return s.replace(/[\u2212\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, "?");
}

const MARGIN = 36;
const ROW_H = 18;

/** Renders a report as a paginated A4 table (landscape when wide) with a repeated header row and page numbers. */
export function toPdf(t: ReportTable, meta: { company: string; generated: string }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const landscape = t.headers.length > 5;
    const doc = new PDFDocument({ size: "A4", layout: landscape ? "landscape" : "portrait", margin: MARGIN, bufferPages: true, info: { Title: pdfSafe(t.title), Author: pdfSafe(meta.company), Creator: "Al-Hameed Nexus" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const width = doc.page.width - MARGIN * 2;
    const bottom = doc.page.height - MARGIN - 18;
    doc.font("Helvetica");
    const weights = t.headers.map((h, c) => Math.max(h.length, ...t.rows.map((r) => String(r[c] ?? "").length), 4));
    const total = weights.reduce((a, b) => a + b, 0);
    const colW = weights.map((w) => (w / total) * width);

    const fit = (text: string, w: number, bold: boolean) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
      let s = pdfSafe(text);
      if (doc.widthOfString(s) <= w - 8) return s;
      while (s.length > 1 && doc.widthOfString(`${s}...`) > w - 8) s = s.slice(0, -1);
      return `${s}...`;
    };
    const drawRow = (y: number, cells: string[], bold: boolean, header: boolean) => {
      if (header) doc.rect(MARGIN, y, width, ROW_H).fill("#E8ECEF");
      doc.fillColor("#142137");
      let x = MARGIN;
      cells.forEach((text, c) => {
        const right = t.amountCols.includes(c) && !header;
        doc.font(bold || header ? "Helvetica-Bold" : "Helvetica").fontSize(8.5).text(fit(text, colW[c]!, bold || header), x + 4, y + 5, { width: colW[c]! - 8, align: right ? "right" : "left", lineBreak: false });
        x += colW[c]!;
      });
      doc.moveTo(MARGIN, y + ROW_H).lineTo(MARGIN + width, y + ROW_H).strokeColor("#D5DBE0").lineWidth(0.5).stroke();
    };

    doc.fillColor("#F06422").fontSize(9).font("Helvetica-Bold").text(pdfSafe(meta.company).toUpperCase(), MARGIN, MARGIN);
    doc.fillColor("#142137").fontSize(16).text(pdfSafe(t.title), MARGIN, MARGIN + 14);
    doc.fillColor("#4D606E").fontSize(9).font("Helvetica").text(pdfSafe(t.subtitle), MARGIN, MARGIN + 36);
    let y = MARGIN + 58;
    drawRow(y, t.headers, false, true);
    y += ROW_H;
    t.rows.forEach((r, ri) => {
      if (y + ROW_H > bottom) {
        doc.addPage();
        y = MARGIN;
        drawRow(y, t.headers, false, true);
        y += ROW_H;
      }
      drawRow(y, r.map((v, c) => (v === null ? "" : t.amountCols.includes(c) && isAmount(v) ? formatAmount(v) : String(v))), t.boldRows.includes(ri), false);
      y += ROW_H;
    });
    if (t.rows.length === 0) { doc.fillColor("#4D606E").font("Helvetica").fontSize(9).text("No data for this period.", MARGIN, y + 8); }

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.page.margins.bottom = 0; // footer sits inside the bottom margin; without this pdfkit would add a blank page
      doc.fillColor("#4D606E").font("Helvetica").fontSize(7.5).text(`${pdfSafe(meta.generated)}  -  Page ${i + 1} of ${range.count}`, MARGIN, doc.page.height - MARGIN - 4, { width, align: "right", lineBreak: false });
    }
    doc.end();
  });
}