import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { toCsv } from "@/lib/csv";
import type { Cell, ReportTable } from "@/lib/report-table";
import { toXlsx } from "@/lib/xlsx";
import { toPdf } from "@/lib/pdf-table";
import { toDecimalString, toMinor, type Minor } from "@/lib/money";
import { audit } from "@/lib/audit";

type Actor = { id: string; role: Role };
const z0 = (v: string | null | undefined) => toMinor(v ?? "0");
const D = toDecimalString;

export interface Range { from: Date; to: Date }

/** Parse ?from=&to= (YYYY-MM-DD). Defaults to the current month; `to` is inclusive of the whole day. */
export function parseRange(from?: string, to?: string, now = new Date()): Range {
  const ok = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s).getTime()) ? new Date(`${s}T00:00:00.000Z`) : null);
  const f = ok(from) ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const t0 = ok(to) ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  const t = new Date(t0.getTime() + 24 * 3600_000 - 1);
  return f <= t ? { from: f, to: t } : { from: t0, to: new Date(f.getTime() + 24 * 3600_000 - 1) };
}

/** Profit & loss from POSTED entries in the range (cash/accrual-neutral: it reports what was booked). */
export async function profitAndLoss(actor: Actor, r: Range, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "reports.view");
  const rows = await client.$queryRaw<{ code: string; name: string; type: string; debit: string; credit: string }[]>`
    SELECT a.code, a.name, a.type::text AS type, COALESCE(SUM(l.debit),0)::text AS debit, COALESCE(SUM(l.credit),0)::text AS credit
    FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED' AND e.date >= ${r.from} AND e.date <= ${r.to}
    JOIN "Account" a ON a.id = l."accountId" AND a.type IN ('INCOME','EXPENSE')
    GROUP BY a.code, a.name, a.type ORDER BY a.code`;
  const income = rows.filter((x) => x.type === "INCOME").map((x) => ({ code: x.code, name: x.name, amount: z0(x.credit) - z0(x.debit) }));
  const expense = rows.filter((x) => x.type === "EXPENSE").map((x) => ({ code: x.code, name: x.name, amount: z0(x.debit) - z0(x.credit) }));
  const totalIncome = income.reduce((s, x) => s + x.amount, 0n);
  const totalExpense = expense.reduce((s, x) => s + x.amount, 0n);
  return { income, expense, totalIncome, totalExpense, net: totalIncome - totalExpense };
}

/** Cash flow over cash + bank accounts. Internal cash<->bank transfers are excluded (they net to zero). */
export async function cashFlow(actor: Actor, r: Range, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "reports.view");
  const [opening] = await client.$queryRaw<{ net: string }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit),0)::text AS net
    FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED' AND e.date < ${r.from}
    JOIN "Account" a ON a.id = l."accountId" AND a."isCash" = true`;
  const months = await client.$queryRaw<{ month: string; inflow: string; outflow: string }[]>`
    SELECT to_char(date_trunc('month', e.date), 'YYYY-MM') AS month,
           COALESCE(SUM(l.debit),0)::text AS inflow, COALESCE(SUM(l.credit),0)::text AS outflow
    FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED' AND e.date >= ${r.from} AND e.date <= ${r.to}
      AND COALESCE(e.category,'') <> 'Account transfer'
    JOIN "Account" a ON a.id = l."accountId" AND a."isCash" = true
    GROUP BY 1 ORDER BY 1`;
  const rows = months.map((m) => ({ month: m.month, inflow: z0(m.inflow), outflow: z0(m.outflow), net: z0(m.inflow) - z0(m.outflow) }));
  const open = z0(opening?.net);
  const net = rows.reduce((s, x) => s + x.net, 0n);
  return { opening: open, rows, net, closing: open + net };
}

export async function accountBalances(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.view");
  const rows = await client.$queryRaw<{ code: string; name: string; type: string; isCash: boolean; debit: string; credit: string }[]>`
    SELECT a.code, a.name, a.type::text AS type, a."isCash" AS "isCash",
           COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.debit END),0)::text AS debit,
           COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.credit END),0)::text AS credit
    FROM "Account" a LEFT JOIN "JournalLine" l ON l."accountId" = a.id
    LEFT JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED'
    GROUP BY a.code, a.name, a.type, a."isCash" ORDER BY a.code`;
  return rows.map((x) => ({ code: x.code, name: x.name, type: x.type, isCash: x.isCash, debit: z0(x.debit), credit: z0(x.credit), net: z0(x.debit) - z0(x.credit) }));
}

export async function trialBalanceReport(actor: Actor, client: PrismaClient = defaultDb) {
  const rows = await accountBalances(actor, client);
  const debit = rows.reduce((s, x) => s + x.debit, 0n);
  const credit = rows.reduce((s, x) => s + x.credit, 0n);
  return { rows, debit, credit, balanced: debit === credit };
}

export interface ProjectRow { id: string; code: string; name: string; status: string; contract: Minor; budget: Minor; income: Minor; expense: Minor; profit: Minor; receivable: Minor; budgetUsedPct: number | null; overBudget: boolean }

/** Per-project profitability, budget comparison and outstanding receivable (contract value − income received). */
export async function projectProfitability(actor: Actor, client: PrismaClient = defaultDb): Promise<ProjectRow[]> {
  assertCan(actor.role, "reports.view");
  const rows = await client.$queryRaw<{ id: string; code: string; name: string; status: string; cv: string; bg: string; income: string; expense: string }[]>`
    SELECT p.id, p.code, p.name, p.status::text AS status, p."contractValue"::text AS cv, p.budget::text AS bg,
           COALESCE(x.income,0)::text AS income, COALESCE(x.expense,0)::text AS expense
    FROM "Project" p LEFT JOIN (
      SELECT e."projectId" AS pid,
             SUM(CASE WHEN a.type = 'INCOME' THEN l.credit - l.debit END) AS income,
             SUM(CASE WHEN a.type = 'EXPENSE' THEN l.debit - l.credit END) AS expense
      FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED' AND e."projectId" IS NOT NULL
      JOIN "Account" a ON a.id = l."accountId" GROUP BY e."projectId") x ON x.pid = p.id
    ORDER BY p.code`;
  return rows.map((x) => {
    const contract = z0(x.cv), budget = z0(x.bg), income = z0(x.income), expense = z0(x.expense);
    const rec = x.status === "CANCELLED" ? 0n : contract - income;
    return {
      id: x.id, code: x.code, name: x.name, status: x.status, contract, budget, income, expense, profit: income - expense,
      receivable: rec > 0n ? rec : 0n,
      budgetUsedPct: budget > 0n ? Number((expense * 10000n) / budget) / 100 : null,
      overBudget: budget > 0n && expense > budget,
    };
  });
}

/** Totals for the dashboard / outstanding-payments report. */
export async function receivablesPayables(actor: Actor, client: PrismaClient = defaultDb) {
  const [projects, balances] = await Promise.all([projectProfitability(actor, client), accountBalances(actor, client)]);
  const payables = balances.filter((b) => b.code === "2000").reduce((s, b) => s - b.net, 0n); // liability: credit − debit
  const active = projects.filter((p) => p.status === "ACTIVE");
  const activeBudget = active.reduce((s, p) => s + p.budget, 0n);
  const activeExpense = active.reduce((s, p) => s + p.expense, 0n);
  return {
    receivables: projects.reduce((s, p) => s + p.receivable, 0n),
    payables: payables > 0n ? payables : 0n,
    budgetUtilizationPct: activeBudget > 0n ? Number((activeExpense * 10000n) / activeBudget) / 100 : null,
    overBudgetProjects: projects.filter((p) => p.overBudget).length,
  };
}

export const REPORTS = ["pnl", "cashflow", "trial-balance", "projects", "receivables"] as const;
export type ReportName = (typeof REPORTS)[number];

export type ExportFormat = "csv" | "xlsx" | "pdf";
export const EXPORT_FORMATS: readonly ExportFormat[] = ["csv", "xlsx", "pdf"];

const TITLES: Record<ReportName, string> = { pnl: "Profit & Loss", cashflow: "Cash Flow", "trial-balance": "Trial Balance", projects: "Project Profitability", receivables: "Receivables" };
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Every report as plain tabular data; CSV, XLSX and PDF are all rendered from this one source so they cannot disagree. */
export async function reportTable(actor: Actor, name: ReportName, r: Range, client: PrismaClient = defaultDb): Promise<ReportTable> {
  assertCan(actor.role, "reports.view");
  const period = `Period ${day(r.from)} to ${day(r.to)}`;
  const t = (headers: string[], rows: Cell[][], amountCols: number[], boldRows: number[] = [], subtitle = period): ReportTable => ({ title: TITLES[name], subtitle, headers, rows, amountCols, boldRows });
  if (name === "pnl") {
    const p = await profitAndLoss(actor, r, client);
    const rows: Cell[][] = [...p.income.map((x) => ["Income", x.code, x.name, D(x.amount)]), ["", "", "Total income", D(p.totalIncome)], ...p.expense.map((x) => ["Expense", x.code, x.name, D(x.amount)]), ["", "", "Total expenses", D(p.totalExpense)], ["", "", "Net profit", D(p.net)]];
    const total = (label: string) => rows.findIndex((x) => x[2] === label);
    return t(["Type", "Code", "Account", "Amount"], rows, [3], [total("Total income"), total("Total expenses"), total("Net profit")]);
  }
  if (name === "cashflow") {
    const c = await cashFlow(actor, r, client);
    const rows: Cell[][] = [["Opening balance", "", "", D(c.opening)], ...c.rows.map((x) => [x.month, D(x.inflow), D(x.outflow), D(x.net)]), ["Closing balance", "", "", D(c.closing)]];
    return t(["Month", "Inflow", "Outflow", "Net"], rows, [1, 2, 3], [0, rows.length - 1]);
  }
  if (name === "trial-balance") {
    const tb = await trialBalanceReport(actor, client);
    return t(["Code", "Account", "Type", "Debit", "Credit", "Net (Dr-Cr)"], tb.rows.map((x) => [x.code, x.name, x.type, D(x.debit), D(x.credit), D(x.net)]), [3, 4, 5], [], "All posted entries to date");
  }
  const rows = await projectProfitability(actor, client);
  const asAt = "All posted entries to date";
  if (name === "receivables") return t(["Project", "Name", "Status", "Contract value", "Received", "Outstanding"], rows.filter((p) => p.receivable > 0n).map((p) => [p.code, p.name, p.status, D(p.contract), D(p.income), D(p.receivable)]), [3, 4, 5], [], asAt);
  return t(["Project", "Name", "Status", "Contract", "Budget", "Income", "Expense", "Profit", "Budget used %"], rows.map((p) => [p.code, p.name, p.status, D(p.contract), D(p.budget), D(p.income), D(p.expense), D(p.profit), p.budgetUsedPct ?? ""]), [3, 4, 5, 6, 7], [], asAt);
}

/** Export any report in the chosen format (audited, with the format recorded). */
export async function exportReport(actor: Actor, name: ReportName, r: Range, format: ExportFormat, client: PrismaClient = defaultDb): Promise<{ body: Uint8Array | string; mime: string; ext: string }> {
  const table = await reportTable(actor, name, r, client);
  await audit({ userId: actor.id, action: "report.export", entity: "Report", entityId: name, metadata: { format } }, client);
  if (format === "csv") return { body: toCsv(table.headers, table.rows), mime: "text/csv; charset=utf-8", ext: "csv" };
  if (format === "xlsx") return { body: toXlsx(table), mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" };
  const company = (await client.company.findFirst({ select: { name: true } }))?.name ?? "Al-Hameed Nexus";
  return { body: await toPdf(table, { company, generated: `Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC` }), mime: "application/pdf", ext: "pdf" };
}

/** CSV export of any report (kept for callers that want text). */
export async function reportCsv(actor: Actor, name: ReportName, r: Range, client: PrismaClient = defaultDb): Promise<string> {
  return (await exportReport(actor, name, r, "csv", client)).body as string;
}