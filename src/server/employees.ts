import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { nextCode } from "@/server/codes";
import { WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };
const opt = (max = 120) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const employeeSchema = z.object({
  name: z.string().trim().min(2).max(100),
  position: opt(),
  department: opt(),
  phone: opt(30),
  email: z.string().trim().email().optional().or(z.literal("")).transform((v) => (v ? v.toLowerCase() : null)),
  joiningDate: z.string().optional().transform((v) => (v ? new Date(v) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), "Invalid date"),
});

/** Employee RECORDS only. Login accounts for employees are a separate, later step (never public registration). */
export async function createEmployee(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  const data = employeeSchema.parse(raw);
  return client.$transaction(async (tx) => {
    const e = await tx.employee.create({ data: { ...data, code: await nextCode(tx, "EMP") } });
    await audit({ userId: actor.id, action: "employee.created", entity: "Employee", entityId: e.id }, tx);
    return e;
  });
}

export async function updateEmployee(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  const data = employeeSchema.parse(raw);
  const e = await client.employee.update({ where: { id }, data });
  await audit({ userId: actor.id, action: "employee.updated", entity: "Employee", entityId: id }, client);
  return e;
}

export async function setEmployeeStatus(actor: Actor, id: string, statusRaw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  const status = z.enum(["ACTIVE", "SUSPENDED", "LEFT"]).parse(statusRaw);
  return client.$transaction(async (tx) => {
    const e = await tx.employee.update({ where: { id }, data: { status } });
    if (e.userId) {
      const u = await tx.user.findUnique({ where: { id: e.userId }, select: { status: true } });
      // Pending / rejected registrations are decided through the approval workflow only, never through this switch.
      if (u && (u.status === "PENDING_APPROVAL" || u.status === "REJECTED")) throw new WorkError("Use registration approvals for this person", "STATE");
      // Suspended / left employees lose access immediately: account disabled and live sessions revoked.
      await tx.user.update({ where: { id: e.userId }, data: { status: status === "ACTIVE" ? "ACTIVE" : "SUSPENDED" } });
      if (status !== "ACTIVE") await tx.session.updateMany({ where: { userId: e.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await audit({ userId: actor.id, action: "employee.status", entity: "Employee", entityId: id, metadata: { status } }, tx);
    return e;
  });
}

export async function listEmployees(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  return client.employee.findMany({ orderBy: { code: "asc" } });
}
