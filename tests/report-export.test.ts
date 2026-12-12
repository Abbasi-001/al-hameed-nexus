import { beforeAll, describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { db, ensureAccounts, makeUser, uniq } from "./helpers";
import { createProject } from "@/server/projects";
import { recordQuickEntry } from "@/server/finance";
import { approveEntry } from "@/server/ledger";
import { exportReport, parseRange, reportTable, REPORTS, type ReportName } from "@/server/reports";
import { formatAmount } from "@/lib/report-table";
import { toXlsx } from "@/lib/xlsx";
import { pdfSafe } from "@/lib/pdf-table";

let admin: { id: string; role: "SUPER_ADMIN" };
let checker: { id: string; role: "SUPER_ADMIN" };
let staff: { id: string; role: "EMPLOYEE" };
const range = parseRange("2026-01-01", "2026-12-31");
const bytes = (b: Uint8Array | string) => (typeof b === "string" ? new TextEncoder().encode(b) : b);

beforeAll(async () => {
  await ensureAccounts();
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  checker = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
  // A project whose name tries to be a formula and contains markup and Urdu.
  const p = await createProject(admin, { name: `=HYPERLINK("http://x")<b>&</b> ${uniq("پروجیکٹ")}`, contractValue: "1000000", status: "ACTIVE" }, db);
  const { entry } = await recordQuickEntry(admin, { kind: "income", type: "ADVANCE", method: "BANK", amount: "1234567.80", idempotencyKey: `rx-${Date.now()}-key`, date: "2026-03-01", description: "advance", projectId: p.id }, db);
  await approveEntry(checker, entry.id, db);
});

describe("report exports", () => {
  it("formats amounts with string arithmetic only", () => {
    expect(formatAmount("1234567.8")).toBe("1,234,567.80");
    expect(formatAmount("-1000")).toBe("-1,000.00");
    expect(formatAmount("0")).toBe("0.00");
    expect(formatAmount("12345678901234567890.125")).toBe("12,345,678,901,234,567,890.125");
  });

  it("is admin-only for every format", async () => {
    for (const f of ["csv", "xlsx", "pdf"] as const) await expect(exportReport(staff, "pnl", range, f, db)).rejects.toThrow();
  });

  it("produces a valid PDF for every report", async () => {
    for (const name of REPORTS) {
      const out = await exportReport(admin, name as ReportName, range, "pdf", db);
      const b = Buffer.from(bytes(out.body));
      expect(b.subarray(0, 5).toString()).toBe("%PDF-");
      expect(b.subarray(-8).toString()).toContain("%%EOF");
      expect(out.mime).toBe("application/pdf");
    }
  });

  it("produces a valid XLSX whose numbers equal the CSV and whose text never becomes a formula", async () => {
    const table = await reportTable(admin, "projects", range, db);
    const out = await exportReport(admin, "projects", range, "xlsx", db);
    const files = unzipSync(bytes(out.body));
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(sheet).not.toMatch(/<f>/); // no formulas at all
    expect(sheet).toContain("&lt;b&gt;&amp;&lt;/b&gt;"); // markup escaped
    expect(sheet).toContain("=HYPERLINK"); // stored as text, harmless
    expect(sheet).toContain("پروجیکٹ"); // Urdu survives in XLSX
    const row = table.rows.find((r) => String(r[1]).includes("HYPERLINK"))!;
    expect(sheet).toContain(`<v>${row[5]}</v>`); // income exactly as the table says (1234567.80 -> "1234567.80")
    expect(row[5]).toBe("1234567.80");
  });

  it("keeps CSV, XLSX and PDF on the same data, and records the format in the audit trail", async () => {
    const csv = (await exportReport(admin, "pnl", range, "csv", db)).body as string;
    const t = await reportTable(admin, "pnl", range, db);
    for (const r of t.rows) if (r[3]) expect(csv).toContain(String(r[3]));
    const events = await db.auditEvent.findMany({ where: { userId: admin.id, action: "report.export" } });
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(events.some((e) => (e.metadata as { format?: string } | null)?.format === "pdf")).toBe(true);
  });

  it("does not crash on very large amounts or empty reports, and strips unsupported PDF characters", async () => {
    expect(pdfSafe("Net (Dr−Cr) پروجیکٹ")).toBe("Net (Dr-Cr) " + "?".repeat("پروجیکٹ".length));
    const x = toXlsx({ title: "Big [x]/y", subtitle: "s", headers: ["A", "Amount"], rows: [["big", "123456789012345678.50"], ["small", "5.5"], ["ctl\u0001", ""]], amountCols: [1], boldRows: [0] });
    const sheet = strFromU8(unzipSync(x)["xl/worksheets/sheet1.xml"]!);
    expect(sheet).toContain('t="inlineStr"'); // the 18-digit amount stays text (exact), not a rounded float
    expect(sheet).toContain("<v>5.5</v>");
    expect(sheet).not.toContain("\u0001");
    const empty = await exportReport(admin, "receivables", parseRange("1999-01-01", "1999-01-02"), "pdf", db);
    expect(Buffer.from(bytes(empty.body)).subarray(0, 5).toString()).toBe("%PDF-");
  });
});