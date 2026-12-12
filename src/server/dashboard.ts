import { db } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import type { Role } from "@/generated/prisma/client";
import { toDecimalString, toMinor } from "@/lib/money";

export type Range = "today" | "week" | "month" | "year";

export function rangeStart(range: Range, now = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (range === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (range === "month") d.setDate(1);
  if (range === "year") { d.setMonth(0); d.setDate(1); }
  return d;
}

type Row = { type: string; is_cash: boolean; debit: string; credit: string };

/** All figures come from POSTED ledger lines. Nothing is hardcoded; zero data => zeros / empty states. */
export async function dashboardData(actor: { role: Role }, range: Range) {
  assertCan(actor.role, "dashboard.view");
  const from = rangeStart(range);
  const [rows, cash, counts, monthly] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT a.type::text AS type, a."isCash" AS is_cash,
             COALESCE(SUM(l.debit),0)::text AS debit, COALESCE(SUM(l.credit),0)::text AS credit
      FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED' AND e.date >= ${from}
      JOIN "Account" a ON a.id = l."accountId" GROUP BY a.type, a."isCash"`,
    db.$queryRaw<{ debit: string; credit: string }[]>`
      SELECT COALESCE(SUM(l.debit),0)::text AS debit, COALESCE(SUM(l.credit),0)::text AS credit
      FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED'
      JOIN "Account" a ON a.id = l."accountId" AND a."isCash" = true`,
    Promise.all([
      db.client.count(),
      db.user.count({ where: { role: "EMPLOYEE", status: "ACTIVE" } }),
      db.project.count({ where: { status: "ACTIVE" } }),
      db.project.count({ where: { status: "COMPLETED" } }),
      db.journalEntry.count({ where: { status: "PENDING_APPROVAL" } }),
    ]),
    db.$queryRaw<{ month: string; income: string; expense: string }[]>`
      SELECT to_char(date_trunc('month', e.date), 'YYYY-MM') AS month,
             COALESCE(SUM(CASE WHEN a.type = 'INCOME' THEN l.credit - l.debit END),0)::text AS income,
             COALESCE(SUM(CASE WHEN a.type = 'EXPENSE' THEN l.debit - l.credit END),0)::text AS expense
      FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED'
      JOIN "Account" a ON a.id = l."accountId"
      WHERE e.date >= date_trunc('month', now()) - interval '11 months'
      GROUP BY 1 ORDER BY 1`,
  ]);

  // Exact integer-paisa (bigint) arithmetic throughout; no floats.
  const net = (type: string, sign: 1n | -1n) =>
    rows.filter((r) => r.type === type).reduce((s, r) => s + sign * (toMinor(r.credit) - toMinor(r.debit)), 0n);
  const revenue = net("INCOME", 1n);
  const expenses = net("EXPENSE", -1n);
  const c = cash[0] ?? { debit: "0", credit: "0" };
  const [clients, employees, activeProjects, completedProjects, pendingApprovals] = counts;

  return {
    range,
    revenue: toDecimalString(revenue),
    expenses: toDecimalString(expenses),
    cashBalance: toDecimalString(toMinor(c.debit) - toMinor(c.credit)),
    clients,
    employees,
    activeProjects,
    completedProjects,
    pendingApprovals,
    monthly: monthly.map((m) => ({ month: m.month, income: Number(m.income), expense: Number(m.expense) })),
  };
}
