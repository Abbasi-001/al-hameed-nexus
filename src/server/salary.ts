import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { MONTH_RE, recentMonths, todayPkt } from "@/lib/datetime";
import { notifyUser } from "@/server/notifications";
import { WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return `${MONTHS[m - 1] ?? month} ${y}`;
}

export const salarySchema = z.object({
  userId: z.string().min(1),
  month: z.string().regex(MONTH_RE, "Use YYYY-MM"),
  paid: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

/** Every employee for one month with a yes/no "paid" flag. No amounts exist anywhere in NEXUS. */
export async function listSalary(actor: Actor, rawMonth: string | undefined, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "salary.manage");
  const month = z.string().regex(MONTH_RE).catch(todayPkt().slice(0, 7)).parse(rawMonth ?? todayPkt().slice(0, 7));
  const [employees, payments] = await Promise.all([
    client.employee.findMany({ where: { userId: { not: null }, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { userId: true, code: true, name: true, position: true } }),
    client.salaryPayment.findMany({ where: { month, revokedAt: null }, select: { userId: true, paidAt: true } }),
  ]);
  const paid = new Map(payments.map((p) => [p.userId, p.paidAt]));
  return { month, rows: employees.map((e) => ({ userId: e.userId as string, code: e.code, name: e.name, position: e.position, paid: paid.has(e.userId as string), paidAt: paid.get(e.userId as string) ?? null })) };
}

/** Tick or untick one employee-month. A new tick notifies the employee once; removing a tick needs a reason. */
export async function setSalaryPaid(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "salary.manage");
  const d = salarySchema.parse(raw);
  if (d.month > todayPkt().slice(0, 7)) throw new WorkError("You cannot mark salary for a future month");
  const emp = await client.employee.findFirst({ where: { userId: d.userId }, select: { id: true } });
  if (!emp) throw new WorkError("Employee not found", "NOT_FOUND");
  if (!d.paid && (d.reason?.length ?? 0) < 5) throw new WorkError("Write why the tick is being removed (at least 5 characters)");

  const changed = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`salary:${d.userId}:${d.month}`}))`;
    const prior = await tx.salaryPayment.findUnique({ where: { userId_month: { userId: d.userId, month: d.month } } });
    if (d.paid) {
      if (prior && !prior.revokedAt) return false; // already paid: no change, no second notification
      const row = prior
        ? await tx.salaryPayment.update({ where: { id: prior.id }, data: { paidById: actor.id, paidAt: new Date(), revokedAt: null, revokeReason: null } })
        : await tx.salaryPayment.create({ data: { userId: d.userId, month: d.month, paidById: actor.id } });
      await audit({ userId: actor.id, action: "salary.paid", entity: "SalaryPayment", entityId: row.id, metadata: { employeeUserId: d.userId, month: d.month } }, tx);
      return true;
    }
    if (!prior || prior.revokedAt) return false;
    await tx.salaryPayment.update({ where: { id: prior.id }, data: { revokedAt: new Date(), revokeReason: d.reason } });
    await audit({ userId: actor.id, action: "salary.unpaid", entity: "SalaryPayment", entityId: prior.id, metadata: { employeeUserId: d.userId, month: d.month, reason: d.reason } }, tx);
    return false;
  });

  if (changed) await notifyUser(d.userId, { kind: "salary.paid", title: `Your salary for ${monthLabel(d.month)} has been paid`, link: "/portal" }, client);
  return { ok: true, notified: changed };
}

/** The signed-in employee's own paid / not-paid status for the last months. */
export async function mySalary(actor: Actor, count = 6, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "salary.view.own");
  const months = recentMonths(count);
  const paid = await client.salaryPayment.findMany({ where: { userId: actor.id, month: { in: months }, revokedAt: null }, select: { month: true } });
  const set = new Set(paid.map((p) => p.month));
  return months.map((m) => ({ month: m, label: monthLabel(m), paid: set.has(m) }));
}
