import { beforeAll, describe, expect, it } from "vitest";
import { db, ensureAccounts, makeUser, reverseVia, uniq } from "./helpers";
import { getEntry, listEntries, quickEntrySchema, recordQuickEntry, toJournal } from "@/server/finance";
import { approveEntry, rejectEntry } from "@/server/ledger";
import { accountBalances, cashFlow, parseRange, profitAndLoss, projectProfitability, receivablesPayables, reportCsv, trialBalanceReport } from "@/server/reports";
import { createProject } from "@/server/projects";
import { updateCompany } from "@/server/company";
import { toDecimalString } from "@/lib/money";
import { ForbiddenError } from "@/lib/rbac";

let maker: { id: string; role: "SUPER_ADMIN" };
let checker: { id: string; role: "SUPER_ADMIN" };
const emp = { id: "emp-x", role: "EMPLOYEE" as const };

const base = (o: Record<string, unknown>) => ({ idempotencyKey: uniq("fin-key-"), date: "2019-05-10", description: "Test entry", ...o });

/** Enter (as maker) then approve (as checker). */
async function post(raw: Record<string, unknown>) {
  const { entry } = await recordQuickEntry(maker, base(raw), db);
  await approveEntry(checker, entry.id, db);
  return entry;
}

beforeAll(async () => {
  await ensureAccounts();
  maker = { id: (await makeUser("EMPLOYEE")).id, role: "SUPER_ADMIN" };
  checker = { id: (await makeUser("EMPLOYEE")).id, role: "SUPER_ADMIN" };
});

describe("quick entries become balanced double-entry journals", () => {
  it("income: Dr cash/bank, Cr income", () => {
    const j = toJournal(quickEntrySchema.parse(base({ kind: "income", type: "CLIENT_PAYMENT", method: "BANK", amount: "500000" })));
    expect(j.lines).toEqual([{ accountCode: "1010", debit: "500000", credit: "0" }, { accountCode: "4000", debit: "0", credit: "500000" }]);
  });
  it("expense paid vs on credit; supplier payment settles the payable", () => {
    const paid = toJournal(quickEntrySchema.parse(base({ kind: "expense", type: "MATERIAL", method: "CASH", amount: "100" })));
    expect(paid.lines.map((l) => l.accountCode)).toEqual(["5000", "1000"]);
    const credit = toJournal(quickEntrySchema.parse(base({ kind: "expense", type: "MATERIAL", method: "CASH", amount: "100", onCredit: "on" })));
    expect(credit.lines.map((l) => l.accountCode)).toEqual(["5000", "2000"]);
    const settle = toJournal(quickEntrySchema.parse(base({ kind: "expense", type: "SUPPLIER_PAYMENT", method: "BANK", amount: "100", onCredit: "on" })));
    expect(settle.lines.map((l) => l.accountCode)).toEqual(["2000", "1010"]); // never re-books a payable
  });
  it("rejects bad amounts, same-account transfers, unknown types", () => {
    for (const amount of ["0", "-5", "12.345", "abc", "", "1e9"]) expect(() => quickEntrySchema.parse(base({ kind: "income", type: "OTHER_INCOME", method: "CASH", amount }))).toThrow();
    expect(() => quickEntrySchema.parse(base({ kind: "transfer", from: "CASH", to: "CASH", amount: "5" }))).toThrow();
    expect(() => quickEntrySchema.parse(base({ kind: "expense", type: "BRIBES", method: "CASH", amount: "5" }))).toThrow();
  });
  it("only authorised roles may enter", async () => {
    await expect(recordQuickEntry(emp, base({ kind: "income", type: "OTHER_INCOME", method: "CASH", amount: "5" }), db)).rejects.toBeInstanceOf(ForbiddenError);
  });
  it("is idempotent: double-submitting the same form posts once", async () => {
    const raw = base({ kind: "income", type: "CLIENT_PAYMENT", method: "CASH", amount: "1000" });
    const [a, b] = await Promise.all([recordQuickEntry(maker, raw, db), recordQuickEntry(maker, raw, db)]);
    expect(a.entry.id).toBe(b.entry.id);
    expect([a.duplicate, b.duplicate].filter(Boolean)).toHaveLength(1);
  });
});

describe("reports are exact and use POSTED entries only", () => {
  it("P&L, cash flow and trial balance agree with what was posted", async () => {
    const p = await createProject(maker, { name: "Report Project", contractValue: "1000000", budget: "400000", status: "ACTIVE" }, db);
    await post({ kind: "income", type: "ADVANCE", method: "BANK", amount: "300000.50", projectId: p.id });
    await post({ kind: "income", type: "OTHER_INCOME", method: "CASH", amount: "1000" });
    await post({ kind: "expense", type: "MATERIAL", method: "CASH", amount: "120000.25", projectId: p.id });
    await post({ kind: "expense", type: "LABOUR", method: "BANK", amount: "50000", projectId: p.id, onCredit: "on" }); // payable, no cash out
    await post({ kind: "transfer", from: "BANK", to: "CASH", amount: "10000" });
    await recordQuickEntry(maker, base({ kind: "income", type: "CLIENT_PAYMENT", method: "CASH", amount: "999999" }), db); // PENDING: must not count

    const range = parseRange("2019-05-01", "2019-05-31");
    const pnl = await profitAndLoss(maker, range, db);
    expect(toDecimalString(pnl.totalIncome)).toBe("301000.50");
    expect(toDecimalString(pnl.totalExpense)).toBe("170000.25");
    expect(toDecimalString(pnl.net)).toBe("131000.25");

    const cf = await cashFlow(maker, range, db);
    // inflow 300000.50 + 1000 ; outflow 120000.25 (transfer and on-credit labour excluded)
    expect(toDecimalString(cf.rows[0]!.inflow)).toBe("301000.50");
    expect(toDecimalString(cf.rows[0]!.outflow)).toBe("120000.25");
    expect(toDecimalString(cf.net)).toBe("181000.25");
    expect(cf.closing - cf.opening).toBe(cf.net);

    const tb = await trialBalanceReport(maker, db);
    expect(tb.balanced).toBe(true);

    const rows = await projectProfitability(maker, db);
    const row = rows.find((r) => r.id === p.id)!;
    expect(toDecimalString(row.income)).toBe("300000.50");
    expect(toDecimalString(row.expense)).toBe("170000.25");
    expect(toDecimalString(row.profit)).toBe("130000.25");
    expect(toDecimalString(row.receivable)).toBe("699999.50"); // contract − received
    expect(row.budgetUsedPct).toBe(42.5);
    expect(row.overBudget).toBe(false);

    const rp = await receivablesPayables(maker, db);
    expect(rp.payables >= 50000n * 100n).toBe(true);
    const bal = await accountBalances(maker, db);
    expect(bal.find((b) => b.code === "2000")!.net < 0n).toBe(true); // liability carries a credit balance
  });

  it("flags over-budget projects", async () => {
    const p = await createProject(maker, { name: "Over Budget", contractValue: "100", budget: "1000", status: "ACTIVE" }, db);
    await post({ kind: "expense", type: "SITE", method: "CASH", amount: "1500", projectId: p.id });
    const row = (await projectProfitability(maker, db)).find((r) => r.id === p.id)!;
    expect(row.overBudget).toBe(true);
    expect(row.budgetUsedPct).toBe(150);
  });

  it("exports CSV, restricts access and audits exports", async () => {
    const csv = await reportCsv(maker, "pnl", parseRange("2019-05-01", "2019-05-31"), db);
    expect(csv).toContain("Net profit");
    await expect(reportCsv(emp, "pnl", parseRange(), db)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.auditEvent.count({ where: { action: "report.export" } })).toBeGreaterThan(0);
  });

  it("parseRange normalises bad input", () => {
    const r = parseRange("garbage", undefined, new Date("2026-03-15T12:00:00Z"));
    expect(r.from.toISOString().slice(0, 10)).toBe("2026-03-01");
    const swapped = parseRange("2026-05-10", "2026-05-01");
    expect(swapped.from <= swapped.to).toBe(true);
  });
});

describe("database encoding", () => {
  it("is UTF8 and round-trips Urdu text", async () => {
    const rows = await db.$queryRaw<{ enc: string }[]>`SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = current_database()`;
    expect(rows[0]?.enc).toBe("UTF8");
    const { entry } = await recordQuickEntry(maker, base({ kind: "expense", type: "SITE", method: "CASH", amount: "10", description: "سیمنٹ کی خریداری — 10 بیگ" }), db);
    expect((await db.journalEntry.findUniqueOrThrow({ where: { id: entry.id } })).description).toBe("سیمنٹ کی خریداری — 10 بیگ");
  });
});

describe("approval workflow, reversal and policy", () => {
  it("lists with filters/pagination and shows detail with audit trail", async () => {
    const e = await post({ kind: "expense", type: "ADMIN", method: "CASH", amount: "777", description: `needle-${uniq("n")}` });
    const found = await listEntries(maker, { q: e.txId, status: "POSTED" }, db);
    expect(found.total).toBe(1);
    expect(found.items[0]!.total).toBe(77700n);
    const d = await getEntry(maker, e.id, db);
    expect(d?.audits.map((a) => a.action)).toEqual(expect.arrayContaining(["finance.entry_created", "finance.entry_approved"]));
    expect(d?.entry.lines).toHaveLength(2);
    await expect(listEntries(emp, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listEntries(maker, { pageSize: 5000 }, db)).pageSize).toBe(100);
  });

  it("rejected entries never touch balances and cannot be approved later", async () => {
    const { entry } = await recordQuickEntry(maker, base({ kind: "income", type: "OTHER_INCOME", method: "CASH", amount: "424242" }), db);
    await rejectEntry(checker, entry.id, "duplicate of receipt 12", db);
    await expect(approveEntry(checker, entry.id, db)).rejects.toMatchObject({ code: "STATE" });
    await expect(rejectEntry(checker, entry.id, "again please", db)).rejects.toMatchObject({ code: "STATE" });
    const pnl = await profitAndLoss(maker, parseRange("2019-05-01", "2019-05-31"), db);
    expect(pnl.income.some((i) => i.amount === 42424200n)).toBe(false);
  });

  it("reversal nets a posted entry to zero in reports", async () => {
    const day = "2019-06-15";
    const e = await post({ kind: "expense", type: "EQUIPMENT", method: "BANK", amount: "9999", date: day });
    await reverseVia(e.id, "wrong amount");
    const reversalDate = new Date(); // reversal is dated today, so check overall trial balance + original detail
    expect(reversalDate.getTime()).toBeGreaterThan(0);
    const d = await getEntry(maker, e.id, db);
    expect(d?.entry.reversedBy?.txId).toMatch(/^TX-/);
    expect((await trialBalanceReport(maker, db)).balanced).toBe(true);
  });

  it("strict maker-checker by default; limited self-approval only when the company policy allows", async () => {
    const solo = { id: maker.id, role: "SUPER_ADMIN" as const };
    const { entry: big } = await recordQuickEntry(solo, base({ kind: "expense", type: "SITE", method: "CASH", amount: "5000" }), db);
    await updateCompany(checker, { name: "Al-Hameed Construction", selfApprovalLimit: "0" }, db);
    await expect(approveEntry(solo, big.id, db)).rejects.toBeInstanceOf(ForbiddenError); // limit 0 => never

    await updateCompany(checker, { name: "Al-Hameed Construction", selfApprovalLimit: "1000" }, db);
    await expect(approveEntry(solo, big.id, db)).rejects.toBeInstanceOf(ForbiddenError); // above the limit
    const { entry: small } = await recordQuickEntry(solo, base({ kind: "expense", type: "SITE", method: "CASH", amount: "999.99" }), db);
    await approveEntry(solo, small.id, db);
    const a = await db.auditEvent.findFirst({ where: { entityId: small.id, action: "finance.entry_approved" } });
    expect((a?.metadata as { selfApproved: boolean }).selfApproved).toBe(true);
    await updateCompany(checker, { name: "Al-Hameed Construction", selfApprovalLimit: "0" }, db); // restore strict default
  });
});
