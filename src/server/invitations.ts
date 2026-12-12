import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { hashToken, newToken } from "@/lib/crypto";
import { hashPassword, passwordProblems } from "@/lib/password";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { AuthError } from "@/server/auth";

const MAX_SUPER_ADMINS = 2;
const ADMIN_CAP_LOCK = 7_204_101; // arbitrary app-wide advisory-lock key
const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

export class InviteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InviteError";
  }
}

/** Only a Super Admin can invite. Returns the raw token ONCE (shown to the inviter / sent by email). */
export async function inviteAdministrator(actor: { id: string; role: Role }, emailRaw: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "users.manage");
  const email = z.string().trim().toLowerCase().email().parse(emailRaw);
  const token = newToken();
  const inv = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADMIN_CAP_LOCK})`; // serialises the "max two admins" check
    const admins = await tx.user.count({ where: { role: "SUPER_ADMIN" } });
    const pending = await tx.invitation.count({ where: { role: "SUPER_ADMIN", acceptedAt: null, expiresAt: { gt: new Date() } } });
    if (admins + pending >= MAX_SUPER_ADMINS) throw new InviteError("Maximum of two Super Administrators reached");
    if (await tx.user.findUnique({ where: { email } })) throw new InviteError("A user with this email already exists");
    const created = await tx.invitation.create({
      data: { email, role: "SUPER_ADMIN", tokenHash: hashToken(token), invitedById: actor.id, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
    });
    await audit({ userId: actor.id, action: "user.invite", entity: "Invitation", entityId: created.id, metadata: { email, role: "SUPER_ADMIN" } }, tx);
    return created;
  });
  return { token, invitationId: inv.id, expiresAt: inv.expiresAt };
}

/**
 * Admin creates a login INVITATION for an existing employee record (no public registration).
 * The employee picks their own username/password via the one-time link; the admin never sees it.
 */
export async function inviteEmployee(actor: { id: string; role: Role }, employeeId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  const emp = await client.employee.findUnique({ where: { id: employeeId } });
  if (!emp) throw new InviteError("Employee not found");
  if (emp.userId) throw new InviteError("This employee already has a login");
  if (emp.status !== "ACTIVE") throw new InviteError("Only active employees can be given a login");
  if (!emp.email) throw new InviteError("Add the employee's email address first");
  if (await client.user.findUnique({ where: { email: emp.email } })) throw new InviteError("A user with this email already exists");

  const token = newToken();
  // Re-inviting replaces any earlier unused link for the same employee.
  await client.invitation.deleteMany({ where: { employeeId, acceptedAt: null } });
  const inv = await client.invitation.create({
    data: { email: emp.email, role: "EMPLOYEE", employeeId, tokenHash: hashToken(token), invitedById: actor.id, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
  });
  await audit({ userId: actor.id, action: "user.invite", entity: "Invitation", entityId: inv.id, metadata: { email: emp.email, role: "EMPLOYEE", employeeId } }, client);
  return { token, invitationId: inv.id, expiresAt: inv.expiresAt };
}

/** Admin creates a one-time invitation so an existing client record gets a read-only portal login. */
export async function inviteClient(actor: { id: string; role: Role }, clientId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.manage");
  const c = await client.client.findUnique({ where: { id: clientId } });
  if (!c) throw new InviteError("Client not found");
  if (c.userId) throw new InviteError("This client already has a login");
  if (c.status === "INACTIVE") throw new InviteError("Only active clients can be given a login");
  if (!c.email) throw new InviteError("Add the client's email address first");
  if (await client.user.findUnique({ where: { email: c.email } })) throw new InviteError("A user with this email already exists");

  const token = newToken();
  await client.invitation.deleteMany({ where: { clientId, acceptedAt: null } });
  const inv = await client.invitation.create({
    data: { email: c.email, role: "CLIENT", clientId, tokenHash: hashToken(token), invitedById: actor.id, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
  });
  await audit({ userId: actor.id, action: "user.invite", entity: "Invitation", entityId: inv.id, metadata: { email: c.email, role: "CLIENT", clientId } }, client);
  return { token, invitationId: inv.id, expiresAt: inv.expiresAt };
}

const acceptSchema = z
  .object({
    token: z.string().min(20),
    name: z.string().trim().min(2).max(100),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/),
    password: z.string().min(12).max(200),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

/** The invited administrator creates their OWN, independent credentials. */
export async function acceptInvitation(raw: unknown, ip: string | null, client: PrismaClient = defaultDb) {
  const input = acceptSchema.parse(raw);
  const problems = passwordProblems(input.password);
  if (problems.length) throw new AuthError(`Password needs ${problems.join(", ")}`, "WEAK_PASSWORD");
  const passwordHash = await hashPassword(input.password);

  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADMIN_CAP_LOCK})`;
    const claimed = await tx.invitation.updateMany({
      where: { tokenHash: hashToken(input.token), acceptedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count !== 1) throw new AuthError("Invitation is invalid or expired", "TOKEN");
    const inv = await tx.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(input.token) } });
    if (inv.role === "SUPER_ADMIN" && (await tx.user.count({ where: { role: "SUPER_ADMIN" } })) >= MAX_SUPER_ADMINS) throw new InviteError("Maximum of two Super Administrators reached");
    const emp = inv.employeeId ? await tx.employee.findUnique({ where: { id: inv.employeeId } }) : null;
    if (inv.employeeId && (!emp || emp.userId || emp.status !== "ACTIVE")) throw new AuthError("Invitation is invalid or expired", "TOKEN");
    const cl = inv.clientId ? await tx.client.findUnique({ where: { id: inv.clientId } }) : null;
    if (inv.clientId && (!cl || cl.userId || inv.role !== "CLIENT")) throw new AuthError("Invitation is invalid or expired", "TOKEN");
    const user = await tx.user.create({
      data: { name: input.name, username: input.username, email: inv.email, passwordHash, role: inv.role, status: "ACTIVE" },
      select: { id: true, username: true, email: true },
    });
    if (emp) await tx.employee.update({ where: { id: emp.id }, data: { userId: user.id } });
    if (cl) await tx.client.update({ where: { id: cl.id }, data: { userId: user.id } });
    await audit({ userId: user.id, action: "user.invite_accepted", entity: "Invitation", entityId: inv.id, ip }, tx);
    return user;
  });
}
