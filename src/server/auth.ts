import type { PrismaClient, Role, User } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { hashToken, newToken } from "@/lib/crypto";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { assertCan } from "@/lib/rbac";
import { randomBytes } from "node:crypto";
import { startLoginChallenge } from "@/server/auth-email";

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12h absolute
export const IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2h idle
const MAX_FAILS = 5;

export class AuthError extends Error {
  constructor(message: string, readonly code: "INVALID" | "LOCKED" | "RATE_LIMITED" | "SUSPENDED" | "PENDING" | "REJECTED" | "WEAK_PASSWORD" | "TOKEN" | "TWO_FACTOR") {
    super(message);
    this.name = "AuthError";
  }
}

export interface SessionUser {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
}

const toSessionUser = (u: Pick<User, "id" | "name" | "username" | "email" | "role" | "mustChangePassword">): SessionUser => ({
  id: u.id,
  name: u.name,
  username: u.username,
  email: u.email,
  role: u.role,
  mustChangePassword: u.mustChangePassword,
});

// Verified against when the account does not exist, so response time does not reveal valid usernames.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("dummy-password-for-timing"));

export async function login(
  identifier: string,
  password: string,
  meta: { ip: string | null; userAgent: string | null; correlationId?: string },
  client: PrismaClient = defaultDb,
): Promise<{ token: string; user: SessionUser; expiresAt: Date }> {
  const id = identifier.trim().toLowerCase();
  const ipLimit = rateLimit(`login:ip:${meta.ip ?? "?"}`, 20, 15 * 60_000);
  const userLimit = rateLimit(`login:user:${id}`, 10, 15 * 60_000);
  if (!ipLimit.ok || !userLimit.ok) {
    await audit({ action: "auth.login", result: "DENIED", ip: meta.ip, metadata: { reason: "rate_limited", identifier: id } }, client);
    throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  }

  const user = await client.user.findFirst({ where: { OR: [{ username: id }, { email: id }] } });
  const now = new Date();

  if (!user) {
    await verifyPassword(await getDummyHash(), password);
    await audit({ action: "auth.login", result: "FAILED", ip: meta.ip, metadata: { reason: "unknown_user", identifier: id } }, client);
    throw new AuthError("Invalid credentials", "INVALID");
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    await audit({ userId: user.id, action: "auth.login", result: "DENIED", ip: meta.ip, metadata: { reason: "locked" } }, client);
    throw new AuthError("Account temporarily locked. Try again later.", "LOCKED");
  }

  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) {
    // A lock that has already expired starts a fresh batch: one wrong guess must not re-lock the account at once.
    const base = user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLogins;
    const fails = base + 1;
    // 15 minute lock after each batch of 5 failures.
    const lockMinutes = fails >= MAX_FAILS ? 15 : 0;
    await client.user.update({
      where: { id: user.id },
      data: { failedLogins: fails, lockedUntil: lockMinutes ? new Date(now.getTime() + lockMinutes * 60_000) : null },
    });
    await audit({ userId: user.id, action: "auth.login", result: "FAILED", ip: meta.ip, metadata: { reason: "bad_password", fails } }, client);
    throw new AuthError("Invalid credentials", "INVALID");
  }

  // Status is revealed only AFTER the correct password, so it cannot be used to probe for usernames.
  if (user.status !== "ACTIVE") {
    await audit({ userId: user.id, action: "auth.login", result: "DENIED", ip: meta.ip, metadata: { reason: user.status.toLowerCase() } }, client);
    if (user.status === "PENDING_APPROVAL") throw new AuthError("Your account is awaiting administrator approval", "PENDING");
    if (user.status === "REJECTED") throw new AuthError("This registration was not approved", "REJECTED");
    throw new AuthError("Account is not active", "SUSPENDED");
  }

  // Signing in by e-mail address needs a VERIFIED address (the username always works).
  if (id.includes("@") && id === user.email && !user.emailVerifiedAt) {
    throw new AuthError("Your email address is not verified yet. Sign in with your username, then verify it under Account security.", "INVALID");
  }

  // Second step: no session exists until the emailed one-time code is entered.
  const policy = (await client.company.findUnique({ where: { id: 1 }, select: { twoFactorPolicy: true } }))?.twoFactorPolicy ?? "OFF";
  const byPolicy = policy === "ALL" || (policy === "ADMINS" && user.role === "SUPER_ADMIN") || (policy === "EMPLOYEES" && user.role === "EMPLOYEE");
  if (user.twoFactorEnabled || byPolicy) throw new TwoFactorRequired(await startLoginChallenge(user, client));

  return issueSession(user, meta, client);
}

/** Mint a session (after the password, and the second step when required, were proven). Existing sessions stay valid (multi-device). */
export async function issueSession(
  user: User,
  meta: { ip: string | null; userAgent: string | null; correlationId?: string },
  client: PrismaClient = defaultDb,
): Promise<{ token: string; user: SessionUser; expiresAt: Date }> {
  const now = new Date();
  const token = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await client.$transaction([
    client.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now } }),
    client.session.create({ data: { tokenHash: hashToken(token), userId: user.id, userAgent: meta.userAgent?.slice(0, 250), ip: meta.ip, expiresAt } }),
  ]);
  await audit({ userId: user.id, action: "auth.login", result: "OK", ip: meta.ip, correlationId: meta.correlationId }, client);
  return { token, user: toSessionUser(user), expiresAt };
}

/** Thrown by login() when the password was right but an emailed code is still required. No session exists yet. */
export class TwoFactorRequired extends AuthError {
  constructor(readonly challengeId: string) {
    super("Enter the code we emailed you", "TWO_FACTOR");
  }
}

export async function getSessionUser(token: string | undefined, client: PrismaClient = defaultDb): Promise<SessionUser | null> {
  if (!token) return null;
  const session = await client.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!session || session.revokedAt) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now || now - session.lastSeenAt.getTime() > IDLE_TTL_MS) return null;
  if (session.user.status !== "ACTIVE") return null;
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await client.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } });
  }
  return toSessionUser(session.user);
}

export async function logout(token: string | undefined, client: PrismaClient = defaultDb): Promise<void> {
  if (!token) return;
  const s = await client.session.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!s) return;
  await client.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
  await audit({ userId: s.userId, action: "auth.logout" }, client);
}

export async function revokeAllSessions(userId: string, actorId: string, client: PrismaClient = defaultDb): Promise<number> {
  const r = await client.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ userId: actorId, action: "auth.sessions_revoked", entity: "User", entityId: userId, metadata: { count: r.count } }, client);
  return r.count;
}

export async function changePassword(userId: string, current: string, next: string, client: PrismaClient = defaultDb): Promise<void> {
  // A stolen session must not be able to brute-force the current password.
  if (!rateLimit(`pwchange:${userId}`, 5, 15 * 60_000).ok) throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  const user = await client.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, current))) {
    await audit({ userId, action: "auth.password_change", result: "FAILED" }, client);
    throw new AuthError("Current password is incorrect", "INVALID");
  }
  const problems = passwordProblems(next);
  if (problems.length) throw new AuthError(`Password needs ${problems.join(", ")}`, "WEAK_PASSWORD");
  if (await verifyPassword(user.passwordHash, next)) throw new AuthError("Choose a password different from the current one", "WEAK_PASSWORD");
  await client.$transaction([
    client.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } }),
    client.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    client.authChallenge.updateMany({ where: { userId, purpose: { in: ["PASSWORD_RESET", "LOGIN_2FA"] }, consumedAt: null }, data: { consumedAt: new Date() } }),
  ]);
  await audit({ userId, action: "auth.password_changed" }, client);
}

/**
 * Administrator-issued temporary password (no email system yet). Shown to the admin ONCE, never stored or logged in clear text;
 * the user is forced to choose their own at next sign-in. All their sessions are revoked and any lock is cleared.
 */
export async function resetPasswordByAdmin(actor: { id: string; role: Role }, targetUserId: string, client: PrismaClient = defaultDb): Promise<{ temporaryPassword: string }> {
  assertCan(actor.role, "users.manage");
  if (actor.id === targetUserId) throw new AuthError("Use the change-password page for your own account", "INVALID");
  const target = await client.user.findUnique({ where: { id: targetUserId }, select: { id: true, status: true } });
  if (!target) throw new AuthError("User not found", "INVALID");
  if (target.status !== "ACTIVE") throw new AuthError("Only active accounts can be reset", "INVALID");
  const temporaryPassword = `${randomBytes(12).toString("base64url")}-Aa1`;
  await client.$transaction([
    client.user.update({ where: { id: target.id }, data: { passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, failedLogins: 0, lockedUntil: null } }),
    client.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    client.authChallenge.updateMany({ where: { userId: target.id, purpose: { in: ["PASSWORD_RESET", "LOGIN_2FA"] }, consumedAt: null }, data: { consumedAt: new Date() } }),
  ]);
  await audit({ userId: actor.id, action: "auth.password_reset_by_admin", entity: "User", entityId: target.id }, client);
  return { temporaryPassword };
}
