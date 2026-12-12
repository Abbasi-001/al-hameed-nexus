import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { hashPassword, passwordProblems } from "@/lib/password";
import { nextCode } from "@/server/codes";
import { AuthError } from "@/server/auth";
import { isInitialized } from "@/server/setup";

type Actor = { id: string; role: Role };

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "Username: 3-32 letters, digits, . _ -"),
    email: z.string().trim().toLowerCase().email().max(200),
    phone: z.string().trim().min(5).max(30),
    jobRole: z.string().trim().min(2).max(100),
    password: z.string().min(1).max(200),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

/**
 * Public employee self-registration. ALWAYS creates role EMPLOYEE in PENDING_APPROVAL; any "role"/"status" the caller sends
 * is ignored (zod strips unknown keys). Nobody can reach the dashboard until an administrator approves.
 */
export async function registerEmployee(raw: unknown, ip: string | null, client: PrismaClient = defaultDb) {
  if (!(await isInitialized(client))) throw new AuthError("The company administrator has not set up NEXUS yet", "INVALID");
  const lim = rateLimit(`register:ip:${ip ?? "?"}`, 5, 60 * 60_000);
  if (!lim.ok) throw new AuthError("Too many registrations from this address. Try again later.", "RATE_LIMITED");
  const input = registerSchema.parse(raw);
  const problems = passwordProblems(input.password);
  if (problems.length) throw new AuthError(`Password needs ${problems.join(", ")}`, "WEAK_PASSWORD");
  const passwordHash = await hashPassword(input.password);

  try {
    return await client.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name: input.name, username: input.username, email: input.email, passwordHash, role: "EMPLOYEE", status: "PENDING_APPROVAL" },
        select: { id: true },
      });
      // Employee record exists but stays SUSPENDED (cannot be assigned work) until approval.
      const emp = await tx.employee.create({
        data: { code: await nextCode(tx, "EMP"), name: input.name, position: input.jobRole, department: input.jobRole, phone: input.phone, email: input.email, status: "SUSPENDED", userId: user.id },
      });
      await tx.notification.create({
        data: { audience: "SUPER_ADMIN", kind: "registration", title: `New employee registration: ${input.name}`, body: `${input.jobRole} - ${input.email}`, link: "/dashboard/approvals" },
      });
      await audit({ userId: user.id, action: "employee.registered", entity: "Employee", entityId: emp.id, ip }, tx);
      return { ok: true as const };
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new AuthError("That username or email is already registered", "INVALID");
    throw e;
  }
}

export async function pendingRegistrations(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  return client.user.findMany({
    where: { role: "EMPLOYEE", status: { in: ["PENDING_APPROVAL", "REJECTED"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, username: true, email: true, status: true, createdAt: true, employeeOf: { select: { id: true, code: true, phone: true, position: true } } },
  });
}

/** Approve or reject a registration. Only a Super Admin can decide; only PENDING/REJECTED employee accounts qualify. */
export async function decideRegistration(actor: Actor, userId: string, decision: "APPROVE" | "REJECT", client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  return client.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, include: { employeeOf: true } });
    if (!u || u.role !== "EMPLOYEE" || !u.employeeOf || !["PENDING_APPROVAL", "REJECTED"].includes(u.status)) {
      throw Object.assign(new Error("Registration not found"), { code: "P2025" });
    }
    const approve = decision === "APPROVE";
    await tx.user.update({ where: { id: u.id }, data: { status: approve ? "ACTIVE" : "REJECTED" } });
    await tx.employee.update({ where: { id: u.employeeOf.id }, data: { status: approve ? "ACTIVE" : "SUSPENDED" } });
    await audit({ userId: actor.id, action: approve ? "employee.registration_approved" : "employee.registration_rejected", entity: "User", entityId: u.id }, tx);
    return { ok: true as const };
  });
}

export async function unreadNotifications(actor: Actor, client: PrismaClient = defaultDb) {
  if (actor.role !== "SUPER_ADMIN") return [];
  return client.notification.findMany({ where: { audience: "SUPER_ADMIN", readAt: null }, orderBy: { createdAt: "desc" }, take: 20 });
}

export async function markNotificationsRead(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  await client.notification.updateMany({ where: { audience: "SUPER_ADMIN", readAt: null }, data: { readAt: new Date() } });
}
