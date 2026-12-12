import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { fmtQty } from "@/server/inventory";

type Actor = { id: string; role: Role };

/** Materials issued to one project: totals per material plus the latest movements. Needs the inventory permission. */
export async function projectStock(actor: Actor, projectId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const [sums, recent] = await Promise.all([
    client.stockMovement.groupBy({ by: ["materialId"], where: { projectId, kind: "ISSUE" }, _sum: { delta: true }, _count: { _all: true } }),
    client.stockMovement.findMany({ where: { projectId, kind: "ISSUE" }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, delta: true, note: true, createdAt: true, material: { select: { id: true, name: true, unit: true } } } }),
  ]);
  const mats = await client.material.findMany({ where: { id: { in: sums.map((s) => s.materialId) } }, select: { id: true, code: true, name: true, unit: true } });
  const byId = new Map(mats.map((m) => [m.id, m]));
  const totals = sums
    .map((s) => ({ material: byId.get(s.materialId)!, issuedMilli: -(s._sum.delta ?? 0), movements: s._count._all }))
    .filter((t) => t.material)
    .sort((a, b) => a.material.name.localeCompare(b.material.name));
  return { totals, recent: recent.map((r) => ({ ...r, issuedLabel: fmtQty(-r.delta) })) };
}

/** Hours reported against one project, per employee (approved vs still waiting for review). Hundredths of an hour as integers: no float drift. */
export async function projectLabour(actor: Actor, projectId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "worksheets.review");
  const rows = await client.worksheet.findMany({ where: { projectId, status: { in: ["APPROVED", "SUBMITTED"] } }, select: { employeeId: true, status: true, hours: true, employee: { select: { name: true, code: true } } } });
  const per = new Map<string, { name: string; code: string; approved: number; waiting: number; days: number }>();
  for (const r of rows) {
    const cur = per.get(r.employeeId) ?? { name: r.employee.name, code: r.employee.code, approved: 0, waiting: 0, days: 0 };
    const h = Math.round(Number(r.hours.toString()) * 100);
    if (r.status === "APPROVED") cur.approved += h; else cur.waiting += h;
    cur.days += 1;
    per.set(r.employeeId, cur);
  }
  const list = [...per.values()].sort((a, b) => b.approved - a.approved);
  return { people: list, approvedHundredths: list.reduce((s, p) => s + p.approved, 0), waitingHundredths: list.reduce((s, p) => s + p.waiting, 0) };
}

export const hoursLabel = (hundredths: number) => (hundredths / 100).toFixed(2);