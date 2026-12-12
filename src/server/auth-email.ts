import { randomInt } from "node:crypto";
import { z } from "zod";
import type { PrismaClient, Role, User } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertCan } from "@/lib/rbac";
import { hashToken, newToken, safeEqual } from "@/lib/crypto";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { rateLimit } from "@/lib/ratelimit";
import { sendMail } from "@/lib/mail";
import { AuthError, issueSession } from "@/server/auth";

const CODE_TTL_MS = 10 * 60_000;
const RESET_TTL_MS = 30 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 3;
const MAX_CODE_FAILS_PER_USER = 5; // across ALL challenges; then the account is locked 15 minutes (same lock as wrong passwords)
type Meta = { ip: string | null; userAgent: string | null; correlationId?: string };
const GENERIC_CODE_ERROR = "That code is wrong or has expired. Sign in again to get a new one.";

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** Codes are bound to their challenge id and HMAC-ed with the server secret: a database leak does not reveal them. */
const codeHash = (challengeId: string, code: string) => hashToken(`${challengeId}:${code}`);
const baseUrl = () => (process.env.NEXUS_PUBLIC_URL ?? "http://localhost:3000").replace(/\/+$/, "");

async function mailCode(to: string, subject: string, code: string) {
  await sendMail({ to, subject, text: `Your Al-Hameed Nexus code is ${code}.\nIt expires in 10 minutes and works once.\nIf you did not ask for it, ignore this email and change your password.` });
}

// ---------- two-step sign-in ----------

/** Create (and email) a sign-in code. Called by login() after the password was verified. Returns the challenge id. */
export async function startLoginChallenge(user: Pick<User, "id" | "email">, client: PrismaClient = defaultDb): Promise<string> {
  const code = newCode();
  await client.authChallenge.updateMany({ where: { userId: user.id, purpose: "LOGIN_2FA", consumedAt: null }, data: { consumedAt: new Date() } }); // one live challenge per user
  const row = await client.authChallenge.create({ data: { userId: user.id, purpose: "LOGIN_2FA", secretHash: "pending", expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  await client.authChallenge.update({ where: { id: row.id }, data: { secretHash: codeHash(row.id, code) } });
  await mailCode(user.email, "Your NEXUS sign-in code", code); // if mail fails the login fails: no session is ever issued without the second step
  return row.id;
}

/** Enter the emailed code: single-use, 5 attempts, 10 minutes. Only now is a session issued. */
export async function verifyLoginCode(challengeId: string, code: string, meta: Meta, client: PrismaClient = defaultDb) {
  // Flood protection only: without a trusted proxy every client shares one IP, so this must stay generous. Real limits are per challenge and per account.
  if (!rateLimit(`2fa:ip:${meta.ip ?? "?"}`, 300, 15 * 60_000).ok) throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  const now = new Date();
  // Count the attempt FIRST (atomically); a wrong guess can never be retried more than MAX_ATTEMPTS times.
  const bumped = await client.authChallenge.updateMany({ where: { id: challengeId, purpose: "LOGIN_2FA", consumedAt: null, expiresAt: { gt: now }, attempts: { lt: MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
  if (bumped.count !== 1) throw new AuthError(GENERIC_CODE_ERROR, "INVALID");
  const ch = await client.authChallenge.findUniqueOrThrow({ where: { id: challengeId }, include: { user: true } });
  if (ch.user.lockedUntil && ch.user.lockedUntil > now) throw new AuthError("Account temporarily locked. Try again later.", "LOCKED");
  if (!safeEqual(ch.secretHash, codeHash(ch.id, code.trim()))) {
    // Account-wide counter: opening many challenges / resending cannot multiply the number of guesses.
    const base = ch.user.lockedUntil && ch.user.lockedUntil <= now ? 0 : ch.user.failedLogins;
    const fails = base + 1;
    await client.user.update({ where: { id: ch.userId }, data: { failedLogins: fails, lockedUntil: fails >= MAX_CODE_FAILS_PER_USER ? new Date(now.getTime() + 15 * 60_000) : null } });
    await audit({ userId: ch.userId, action: "auth.2fa", result: "FAILED", ip: meta.ip, metadata: { fails } }, client);
    throw new AuthError(GENERIC_CODE_ERROR, "INVALID");
  }
  const used = await client.authChallenge.updateMany({ where: { id: ch.id, consumedAt: null }, data: { consumedAt: now } }); // replay protection
  if (used.count !== 1) throw new AuthError(GENERIC_CODE_ERROR, "INVALID");
  if (ch.user.status !== "ACTIVE") throw new AuthError("Account is not active", "SUSPENDED");
  // The code went to the address on file, so entering it also proves the owner controls that address.
  const user = ch.user.emailVerifiedAt ? ch.user : await client.user.update({ where: { id: ch.userId }, data: { emailVerifiedAt: now } });
  await audit({ userId: ch.userId, action: "auth.2fa", result: "OK", ip: meta.ip }, client);
  return issueSession(user, meta, client);
}

/** Send a fresh code for the same sign-in attempt (max 3 sends; the old code stops working). */
export async function resendLoginCode(challengeId: string, ip: string | null, client: PrismaClient = defaultDb): Promise<void> {
  if (!rateLimit(`2fa:resend:ip:${ip ?? "?"}`, 100, 15 * 60_000).ok || !rateLimit(`2fa:resend:${challengeId}`, 3, 10 * 60_000).ok) throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  const code = newCode();
  const r = await client.authChallenge.updateMany({
    where: { id: challengeId, purpose: "LOGIN_2FA", consumedAt: null, expiresAt: { gt: new Date() }, sends: { lt: MAX_SENDS } },
    data: { secretHash: codeHash(challengeId, code), sends: { increment: 1 }, expiresAt: new Date(Date.now() + CODE_TTL_MS) },
  });
  if (r.count !== 1) throw new AuthError("This sign-in attempt can no longer be resent. Sign in again.", "INVALID");
  const ch = await client.authChallenge.findUniqueOrThrow({ where: { id: challengeId }, include: { user: { select: { email: true } } } });
  await mailCode(ch.user.email, "Your NEXUS sign-in code", code);
}

// ---------- forgot / reset password ----------

/**
 * Public. The caller ALWAYS gets the same answer whether or not the address is registered, rate-limited per IP and per address.
 * The emailed token is random, single-use, valid 30 minutes; only its hash is stored.
 */
export async function requestPasswordReset(emailRaw: string, ip: string | null, client: PrismaClient = defaultDb): Promise<void> {
  const email = emailRaw.trim().toLowerCase().slice(0, 200);
  if (!rateLimit(`forgot:ip:${ip ?? "?"}`, 100, 60 * 60_000).ok || !rateLimit(`forgot:email:${email}`, 3, 60 * 60_000).ok) return; // silently ignored: same response
  const user = await client.user.findFirst({ where: { email, status: "ACTIVE" }, select: { id: true, email: true } });
  if (!user) return;
  // Background: the response for a registered address takes no longer than for an unknown one (no timing oracle).
  void (async () => {
    const token = newToken();
    await client.$transaction([
      client.authChallenge.updateMany({ where: { userId: user.id, purpose: "PASSWORD_RESET", consumedAt: null }, data: { consumedAt: new Date() } }),
      client.authChallenge.create({ data: { userId: user.id, purpose: "PASSWORD_RESET", secretHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } }),
    ]);
    await audit({ userId: user.id, action: "auth.password_reset_requested", ip }, client);
    await sendMail({ to: user.email, subject: "Reset your NEXUS password", text: `Open this link within 30 minutes to choose a new password:\n${baseUrl()}/reset-password?token=${token}\n\nIf you did not ask for this, ignore this email; your password is unchanged.` });
  })().catch((e: unknown) => {
    console.error("Password reset email failed:", e instanceof Error ? e.message : "unknown"); // never logs the token
  });
}

const resetSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(200), confirm: z.string().max(200) });

/** Use the emailed token: single-use, strong password enforced, every session revoked, owner notified. */
export async function resetPassword(raw: unknown, ip: string | null, client: PrismaClient = defaultDb): Promise<void> {
  if (!rateLimit(`reset:ip:${ip ?? "?"}`, 100, 60 * 60_000).ok) throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  const v = resetSchema.parse(raw);
  if (v.password !== v.confirm) throw new AuthError("The new passwords do not match", "WEAK_PASSWORD");
  const problems = passwordProblems(v.password);
  if (problems.length) throw new AuthError(`Password needs ${problems.join(", ")}`, "WEAK_PASSWORD"); // checked BEFORE consuming, so the user can retry
  const now = new Date();
  const ch = await client.authChallenge.findFirst({ where: { secretHash: hashToken(v.token), purpose: "PASSWORD_RESET", consumedAt: null, expiresAt: { gt: now } }, include: { user: true } });
  if (!ch || ch.user.status !== "ACTIVE") throw new AuthError("This reset link is invalid or has expired. Request a new one.", "TOKEN");
  const used = await client.authChallenge.updateMany({ where: { id: ch.id, consumedAt: null }, data: { consumedAt: now } });
  if (used.count !== 1) throw new AuthError("This reset link is invalid or has expired. Request a new one.", "TOKEN");
  await client.$transaction([
    client.user.update({ where: { id: ch.userId }, data: { passwordHash: await hashPassword(v.password), mustChangePassword: false, failedLogins: 0, lockedUntil: null } }),
    client.session.updateMany({ where: { userId: ch.userId, revokedAt: null }, data: { revokedAt: now } }),
    client.authChallenge.updateMany({ where: { userId: ch.userId, purpose: "PASSWORD_RESET", consumedAt: null }, data: { consumedAt: now } }),
  ]);
  await audit({ userId: ch.userId, action: "auth.password_reset_completed", ip }, client);
  void sendMail({ to: ch.user.email, subject: "Your NEXUS password was changed", text: "Your password was just changed using a reset link. If this was not you, contact your administrator immediately." }).catch(() => undefined);
}

// ---------- email address: verify / change ----------

const emailSchema = z.string().trim().toLowerCase().email().max(200);

/** Needs the current password AND proof of the NEW address (a code sent there). Also used to verify the current address. */
export async function requestEmailChange(userId: string, currentPassword: string, newEmailRaw: string, client: PrismaClient = defaultDb): Promise<void> {
  if (!rateLimit(`emailchange:${userId}`, 5, 60 * 60_000).ok) throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  const user = await client.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    await audit({ userId, action: "auth.email_change", result: "FAILED" }, client);
    throw new AuthError("Current password is incorrect", "INVALID");
  }
  const email = emailSchema.parse(newEmailRaw);
  if (email === user.email && user.emailVerifiedAt) throw new AuthError("That is already your verified address", "INVALID");
  const taken = email !== user.email && (await client.user.findFirst({ where: { email }, select: { id: true } }));
  if (taken) throw new AuthError("That address cannot be used", "INVALID"); // same wording for every refusal
  const code = newCode();
  const row = await client.authChallenge.create({ data: { userId, purpose: "EMAIL_CHANGE", secretHash: "pending", newEmail: email, expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  await client.authChallenge.update({ where: { id: row.id }, data: { secretHash: codeHash(row.id, code) } });
  await client.authChallenge.updateMany({ where: { userId, purpose: "EMAIL_CHANGE", consumedAt: null, id: { not: row.id } }, data: { consumedAt: new Date() } });
  await mailCode(email, "Confirm your NEXUS email address", code);
}

export async function confirmEmailChange(userId: string, code: string, client: PrismaClient = defaultDb): Promise<{ email: string }> {
  const now = new Date();
  const ch = await client.authChallenge.findFirst({ where: { userId, purpose: "EMAIL_CHANGE", consumedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" } });
  if (!ch?.newEmail) throw new AuthError(GENERIC_CODE_ERROR, "INVALID");
  const bumped = await client.authChallenge.updateMany({ where: { id: ch.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
  if (bumped.count !== 1 || !safeEqual(ch.secretHash, codeHash(ch.id, code.trim()))) throw new AuthError(GENERIC_CODE_ERROR, "INVALID");
  const used = await client.authChallenge.updateMany({ where: { id: ch.id, consumedAt: null }, data: { consumedAt: now } });
  if (used.count !== 1) throw new AuthError(GENERIC_CODE_ERROR, "INVALID");
  const before = await client.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  try {
    await client.user.update({ where: { id: userId }, data: { email: ch.newEmail, emailVerifiedAt: now } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AuthError("That address cannot be used", "INVALID");
    throw e;
  }
  await audit({ userId, action: "auth.email_changed", metadata: { from: before.email, to: ch.newEmail } }, client);
  if (before.email !== ch.newEmail) void sendMail({ to: before.email, subject: "Your NEXUS email address was changed", text: `The sign-in address of your account was changed to ${ch.newEmail}. If this was not you, contact your administrator immediately.` }).catch(() => undefined);
  return { email: ch.newEmail };
}

// ---------- settings ----------

/** Per-account opt-in; needs a verified address (that is where the codes go) and the current password. */
export async function setTwoFactor(userId: string, enabled: boolean, currentPassword: string, client: PrismaClient = defaultDb): Promise<void> {
  if (!rateLimit(`2fa-toggle:${userId}`, 5, 15 * 60_000).ok) throw new AuthError("Too many attempts. Try again later.", "RATE_LIMITED");
  const user = await client.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    await audit({ userId, action: "auth.2fa_toggle", result: "FAILED" }, client);
    throw new AuthError("Current password is incorrect", "INVALID");
  }
  if (enabled && !user.emailVerifiedAt) throw new AuthError("Verify your email address first", "INVALID");
  await client.user.update({ where: { id: userId }, data: { twoFactorEnabled: enabled } });
  await audit({ userId, action: enabled ? "auth.2fa_enabled" : "auth.2fa_disabled" }, client);
  if (!enabled) void sendMail({ to: user.email, subject: "Two-step sign-in was turned off", text: "Two-step sign-in was turned off for your NEXUS account. If this was not you, contact your administrator immediately." }).catch(() => undefined);
}

const policySchema = z.enum(["OFF", "ADMINS", "EMPLOYEES", "ALL"]);

/** Admin setting: who must use the second step. Weakening it (back to OFF) is audited with old and new value. */
export async function setTwoFactorPolicy(actor: { id: string; role: Role }, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "company.manage");
  const policy = policySchema.parse((raw as { twoFactorPolicy?: unknown } | null)?.twoFactorPolicy);
  // An administrator must be able to receive the code before the policy can cover them (no self lock-out).
  if (policy === "ADMINS" || policy === "ALL") {
    const me = await client.user.findUnique({ where: { id: actor.id }, select: { emailVerifiedAt: true } });
    if (!me?.emailVerifiedAt) throw new AuthError("Verify your own email address first (Account security), so you are not locked out", "INVALID");
  }
  const before = await client.company.findUnique({ where: { id: 1 }, select: { twoFactorPolicy: true } });
  await client.company.upsert({ where: { id: 1 }, update: { twoFactorPolicy: policy }, create: { id: 1, name: "Al-Hameed Construction", twoFactorPolicy: policy } });
  await audit({ userId: actor.id, action: "company.two_factor_policy", entity: "Company", entityId: "1", metadata: { from: before?.twoFactorPolicy ?? "OFF", to: policy } }, client);
  return { twoFactorPolicy: policy };
}
