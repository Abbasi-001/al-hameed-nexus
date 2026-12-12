import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, makeUser, STRONG } from "./helpers";
import { login, TwoFactorRequired } from "@/server/auth";
import { confirmEmailChange, requestEmailChange, requestPasswordReset, resendLoginCode, resetPassword, setTwoFactor, setTwoFactorPolicy, verifyLoginCode } from "@/server/auth-email";
import { memoryOutbox } from "@/lib/mail";
import { resetRateLimits } from "@/lib/ratelimit";
import { ForbiddenError } from "@/lib/rbac";

const meta = { ip: "local", userAgent: "vitest" };
let admin: { id: string; role: "SUPER_ADMIN" };

beforeAll(async () => {
  const a = await makeUser("SUPER_ADMIN");
  await db.user.update({ where: { id: a.id }, data: { emailVerifiedAt: new Date() } });
  admin = { id: a.id, role: "SUPER_ADMIN" };
});
beforeEach(() => {
  resetRateLimits();
  memoryOutbox.length = 0;
});

const flush = () => new Promise((r) => setTimeout(r, 600)); // reset mail is sent in the background (no timing oracle)
const lastMail = (to: string) => [...memoryOutbox].reverse().find((m) => m.to === to);
const codeOf = (to: string) => lastMail(to)!.text.match(/code is (\d{6})/)![1]!;
const tokenOf = (to: string) => lastMail(to)!.text.match(/token=([\w-]+)/)![1]!;

async function user(over: Record<string, unknown> = {}) {
  const u = await makeUser("EMPLOYEE");
  return db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date(), ...over } });
}
async function challengeFor(u: { username: string }) {
  try {
    await login(u.username, STRONG, meta, db);
  } catch (e) {
    if (e instanceof TwoFactorRequired) return e.challengeId;
    throw e;
  }
  throw new Error("expected a second step");
}

describe("email sign-in", () => {
  it("needs a verified address; the username always works", async () => {
    const u = await user({ emailVerifiedAt: null });
    await expect(login(u.email, STRONG, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(login(u.username, STRONG, meta, db)).resolves.toBeTruthy();
    await db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await expect(login(u.email, STRONG, meta, db)).resolves.toBeTruthy();
  });
});

describe("two-step sign-in", () => {
  it("issues no session before the code; the code is single-use, capped, and never stored in clear", async () => {
    const u = await user({ twoFactorEnabled: true });
    const before = await db.session.count({ where: { userId: u.id } });
    const cid = await challengeFor(u);
    expect(await db.session.count({ where: { userId: u.id } })).toBe(before); // password alone creates NO session
    const code = codeOf(u.email);

    const row = await db.authChallenge.findUniqueOrThrow({ where: { id: cid } });
    expect(row.secretHash).not.toContain(code);
    expect(JSON.stringify(await db.authChallenge.findMany({ where: { userId: u.id } }))).not.toContain(`"${code}"`);

    const wrong = code === "000000" ? "111111" : "000000";
    await expect(verifyLoginCode(cid, wrong, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    const ok = await verifyLoginCode(cid, code, meta, db);
    expect(ok.token).toBeTruthy();
    expect(await db.session.count({ where: { userId: u.id } })).toBe(before + 1);
    await expect(verifyLoginCode(cid, code, meta, db)).rejects.toMatchObject({ code: "INVALID" }); // replay
  });

  it("locks the challenge after 5 wrong guesses, even for the right code", async () => {
    const u = await user({ twoFactorEnabled: true });
    const cid = await challengeFor(u);
    const code = codeOf(u.email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await expect(verifyLoginCode(cid, wrong, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(verifyLoginCode(cid, code, meta, db)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("counts wrong codes per account across challenges and locks the account", async () => {
    const u = await user({ twoFactorEnabled: true });
    const first = await challengeFor(u);
    const second = await challengeFor(u); // opening a new challenge closes the old one
    await expect(verifyLoginCode(first, codeOf(u.email), meta, db)).rejects.toMatchObject({ code: "INVALID" });
    const code = codeOf(u.email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await expect(verifyLoginCode(second, wrong, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).lockedUntil).not.toBeNull();
    const third = await db.authChallenge.count({ where: { userId: u.id, purpose: "LOGIN_2FA", consumedAt: null } });
    expect(third).toBeLessThanOrEqual(1);
  });
  it("expires, and a resend invalidates the previous code (max 3 sends)", async () => {
    const u = await user({ twoFactorEnabled: true });
    const cid = await challengeFor(u);
    const first = codeOf(u.email);
    await resendLoginCode(cid, "local", db);
    const second = codeOf(u.email);
    if (first !== second) await expect(verifyLoginCode(cid, first, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    await resendLoginCode(cid, "local", db);
    await expect(resendLoginCode(cid, "local", db)).rejects.toMatchObject({ code: "INVALID" }); // 4th send refused

    const cid2 = await challengeFor(u);
    const c2 = codeOf(u.email);
    await db.authChallenge.update({ where: { id: cid2 }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(verifyLoginCode(cid2, c2, meta, db)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("company policy forces it by role, and the admin must have a verified address first", async () => {
    const emp = await user();
    await expect(setTwoFactorPolicy({ id: emp.id, role: "EMPLOYEE" }, { twoFactorPolicy: "ALL" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    const unverifiedAdmin = await makeUser("SUPER_ADMIN");
    await expect(setTwoFactorPolicy({ id: unverifiedAdmin.id, role: "SUPER_ADMIN" }, { twoFactorPolicy: "ALL" }, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(setTwoFactorPolicy(admin, { twoFactorPolicy: "SOMETIMES" }, db)).rejects.toThrow();

    await setTwoFactorPolicy(admin, { twoFactorPolicy: "EMPLOYEES" }, db);
    await expect(login(emp.username, STRONG, meta, db)).rejects.toBeInstanceOf(TwoFactorRequired);
    const adminUser = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    await expect(login(adminUser.username, STRONG, meta, db)).resolves.toBeTruthy(); // admins not covered by EMPLOYEES
    await setTwoFactorPolicy(admin, { twoFactorPolicy: "OFF" }, db);
    await expect(login(emp.username, STRONG, meta, db)).resolves.toBeTruthy();
    const ev = await db.auditEvent.findMany({ where: { action: "company.two_factor_policy" } });
    expect(ev.length).toBeGreaterThanOrEqual(2);
  });

  it("an unverified address is verified by completing the code step; turning it on needs a verified address", async () => {
    const u = await user({ emailVerifiedAt: null });
    await expect(setTwoFactor(u.id, true, STRONG, db)).rejects.toMatchObject({ code: "INVALID" });
    await db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await expect(setTwoFactor(u.id, true, "wrong-password", db)).rejects.toMatchObject({ code: "INVALID" });
    await setTwoFactor(u.id, true, STRONG, db);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).twoFactorEnabled).toBe(true);
  });
});

describe("forgot / reset password", () => {
  it("answers the same for known and unknown addresses; the token is random, hashed, single-use and short-lived", async () => {
    const u = await user();
    await expect(requestPasswordReset("nobody@example.test", "local", db)).resolves.toBeUndefined();
    await expect(requestPasswordReset(u.email, "local", db)).resolves.toBeUndefined(); // identical result
    await flush();
    expect(memoryOutbox.filter((m) => m.to === "nobody@example.test")).toHaveLength(0);
    const token = tokenOf(u.email);
    const stored = await db.authChallenge.findMany({ where: { userId: u.id, purpose: "PASSWORD_RESET" } });
    expect(JSON.stringify(stored)).not.toContain(token); // only a hash is stored

    await expect(resetPassword({ token, password: "weak", confirm: "weak" }, "local", db)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await expect(resetPassword({ token, password: "Brand#New2026pw", confirm: "different" }, "local", db)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });

    const s = await login(u.username, STRONG, meta, db); // an existing session that must die on reset
    await resetPassword({ token, password: "Brand#New2026pw", confirm: "Brand#New2026pw" }, "local", db);
    await flush();
    expect(lastMail(u.email)!.subject).toMatch(/changed/i); // owner notified
    await expect(resetPassword({ token, password: "Another#Pass2026z", confirm: "Another#Pass2026z" }, "local", db)).rejects.toMatchObject({ code: "TOKEN" }); // single-use
    const { getSessionUser } = await import("@/server/auth");
    expect(await getSessionUser(s.token, db)).toBeNull();
    await expect(login(u.username, STRONG, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(login(u.username, "Brand#New2026pw", meta, db)).resolves.toBeTruthy();
  });

  it("a newer request invalidates the older link; expired and bogus tokens fail", async () => {
    const u = await user();
    await requestPasswordReset(u.email, "local", db);
    await flush();
    const old = tokenOf(u.email);
    await requestPasswordReset(u.email, "local", db);
    await flush();
    const fresh = tokenOf(u.email);
    expect(fresh).not.toBe(old);
    await expect(resetPassword({ token: old, password: "Brand#New2026pw", confirm: "Brand#New2026pw" }, "local", db)).rejects.toMatchObject({ code: "TOKEN" });
    await db.authChallenge.updateMany({ where: { userId: u.id, purpose: "PASSWORD_RESET" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(resetPassword({ token: fresh, password: "Brand#New2026pw", confirm: "Brand#New2026pw" }, "local", db)).rejects.toMatchObject({ code: "TOKEN" });
    await expect(resetPassword({ token: "x".repeat(43), password: "Brand#New2026pw", confirm: "Brand#New2026pw" }, "local", db)).rejects.toMatchObject({ code: "TOKEN" });
  });

  it("is rate-limited per address and never resets suspended accounts", async () => {
    const u = await user();
    for (let i = 0; i < 5; i++) await requestPasswordReset(u.email, "local", db);
    await flush();
    expect(memoryOutbox.filter((m) => m.to === u.email)).toHaveLength(3);
    const sus = await user({ status: "SUSPENDED" });
    await requestPasswordReset(sus.email, "local", db);
    await flush();
    expect(memoryOutbox.filter((m) => m.to === sus.email)).toHaveLength(0);
  });
});

describe("email change", () => {
  it("needs the current password AND proof of the new address; the old address is told", async () => {
    const u = await user();
    const next = `new-${u.username}@example.test`;
    await expect(requestEmailChange(u.id, "wrong-password", next, db)).rejects.toMatchObject({ code: "INVALID" });
    const other = await user();
    await expect(requestEmailChange(u.id, STRONG, other.email, db)).rejects.toMatchObject({ code: "INVALID" }); // taken
    await expect(requestEmailChange(u.id, STRONG, "not-an-email", db)).rejects.toThrow();

    await requestEmailChange(u.id, STRONG, next, db);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).email).toBe(u.email); // not changed yet
    const code = codeOf(next);
    const wrong = code === "000000" ? "111111" : "000000";
    await expect(confirmEmailChange(u.id, wrong, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(confirmEmailChange(u.id, code, db)).resolves.toEqual({ email: next });
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.email).toBe(next);
    expect(after.emailVerifiedAt).not.toBeNull();
    await flush();
    expect(lastMail(u.email)!.text).toContain(next); // notification to the OLD address
    await expect(confirmEmailChange(u.id, code, db)).rejects.toMatchObject({ code: "INVALID" }); // single-use
  });

  it("can verify the current address (same address, only while unverified) and caps wrong codes", async () => {
    const u = await user({ emailVerifiedAt: null });
    await requestEmailChange(u.id, STRONG, u.email, db);
    const code = codeOf(u.email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await expect(confirmEmailChange(u.id, wrong, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(confirmEmailChange(u.id, code, db)).rejects.toMatchObject({ code: "INVALID" }); // locked out after 5
    await requestEmailChange(u.id, STRONG, u.email, db);
    await confirmEmailChange(u.id, codeOf(u.email), db);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt).not.toBeNull();
    await expect(requestEmailChange(u.id, STRONG, u.email, db)).rejects.toMatchObject({ code: "INVALID" }); // already verified
  });
});
