import { beforeAll, describe, expect, it } from "vitest";
import { createDb } from "@/lib/db";
import type { Role } from "@/generated/prisma/client";
import { freshDatabase, makeUser as makeUserIn, STRONG, uniq } from "./helpers";

// This file needs a pristine database (first-run setup is one-shot), independent of other test files.
const db = createDb(await freshDatabase("nexus_setup_auth"));
const makeUser = (role: Role) => makeUserIn(role, STRONG, db);
import { initializeInstallation, isInitialized, SetupError } from "@/server/setup";
import { AuthError, getSessionUser, login, logout } from "@/server/auth";
import { acceptInvitation, inviteAdministrator } from "@/server/invitations";
import { resetRateLimits } from "@/lib/ratelimit";

const meta = { ip: "10.0.0.5", userAgent: "vitest" };
const form = (o: Record<string, string> = {}) => {
  const u = uniq("admin");
  return { name: "Abdul Rehman Abbasi", username: u, email: `${u}@example.test`, password: STRONG, confirmPassword: STRONG, ...o };
};

describe("first-run setup (atomic, one-shot)", () => {
  it("is not initialized on a fresh database", async () => {
    expect(await isInitialized(db)).toBe(false);
  });

  it("rejects weak passwords and mismatches", async () => {
    await expect(initializeInstallation(form({ password: "weak", confirmPassword: "weak" }), null, db)).rejects.toBeInstanceOf(SetupError);
    await expect(initializeInstallation(form({ confirmPassword: "different" }), null, db)).rejects.toBeInstanceOf(SetupError);
    expect(await isInitialized(db)).toBe(false);
  });

  it("lets exactly ONE of many concurrent attempts create the Super Admin", async () => {
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => initializeInstallation(form(), "1.2.3.4", db)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.user.count({ where: { role: "SUPER_ADMIN" } })).toBe(1);
    expect(await isInitialized(db)).toBe(true);
    const admin = await db.user.findFirstOrThrow({ where: { role: "SUPER_ADMIN" } });
    expect(admin.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(await db.account.count()).toBeGreaterThan(10);
  });

  it("permanently refuses any further setup", async () => {
    await expect(initializeInstallation(form(), null, db)).rejects.toMatchObject({ code: "ALREADY_INITIALIZED" });
    expect(await db.user.count({ where: { role: "SUPER_ADMIN" } })).toBe(1);
  });
});

describe("login / sessions", () => {
  beforeAll(() => resetRateLimits());

  it("logs in, resolves the session, and logs out (token revoked)", async () => {
    const u = await makeUser("EMPLOYEE");
    const { token, user } = await login(u.username, STRONG, meta, db);
    expect(user.role).toBe("EMPLOYEE");
    expect((await getSessionUser(token, db))?.id).toBe(u.id);
    const stored = await db.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(stored.tokenHash).not.toBe(token); // only the hash is stored
    await logout(token, db);
    expect(await getSessionUser(token, db)).toBeNull();
  });

  it("gives identical errors for unknown user and wrong password", async () => {
    const u = await makeUser("EMPLOYEE");
    const a = await login("nobody-here", STRONG, { ...meta, ip: "9.9.9.1" }, db).catch((e: AuthError) => e);
    const b = await login(u.username, "WrongPassword!1", { ...meta, ip: "9.9.9.2" }, db).catch((e: AuthError) => e);
    expect((a as AuthError).message).toBe((b as AuthError).message);
  });

  it("locks the account after repeated failures, even for the right password", async () => {
    const u = await makeUser("EMPLOYEE");
    for (let i = 0; i < 5; i++) await login(u.username, "bad", { ...meta, ip: `8.8.8.${i}` }, db).catch(() => {});
    await expect(login(u.username, STRONG, { ...meta, ip: "8.8.8.99" }, db)).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("rate-limits a flood from one IP", async () => {
    resetRateLimits();
    const flood = { ip: "7.7.7.7", userAgent: "x" };
    let limited = 0;
    for (let i = 0; i < 25; i++) {
      await login(`ghost${i}`, "x", flood, db).catch((e: AuthError) => { if (e.code === "RATE_LIMITED") limited++; });
    }
    expect(limited).toBeGreaterThan(0);
  });

  it("rejects suspended users and never records secrets in the audit log", async () => {
    resetRateLimits();
    const u = await makeUser("EMPLOYEE");
    await db.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } });
    await expect(login(u.username, STRONG, { ...meta, ip: "6.6.6.6" }, db)).rejects.toMatchObject({ code: "SUSPENDED" });
    const events = JSON.stringify(await db.auditEvent.findMany({ take: 500 }), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(events).not.toContain(STRONG);
    expect(events).not.toContain("argon2id");
  });
});

describe("administrator invitations", () => {
  it("only a Super Admin can invite; invitee sets own credentials; max two admins", async () => {
    // One Super Admin already exists from the setup test.
    const admin = await db.user.findFirstOrThrow({ where: { role: "SUPER_ADMIN" } });
    const emp = await makeUser("EMPLOYEE");
    await expect(inviteAdministrator({ id: emp.id, role: "EMPLOYEE" }, "x@example.test", db)).rejects.toThrow();

    const { token } = await inviteAdministrator({ id: admin.id, role: "SUPER_ADMIN" }, "father@example.test", db);
    await expect(inviteAdministrator({ id: admin.id, role: "SUPER_ADMIN" }, "third@example.test", db)).rejects.toThrow(/Maximum/);

    const own = "Fath3r!OwnPassword";
    const created = await acceptInvitation({ token, name: "Company Owner", username: uniq("owner"), password: own, confirmPassword: own }, null, db);
    const row = await db.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.role).toBe("SUPER_ADMIN");
    expect(row.passwordHash).not.toBe(admin.passwordHash); // independent credentials

    // token is single use
    await expect(acceptInvitation({ token, name: "Evil Twin", username: uniq("evil"), password: own, confirmPassword: own }, null, db)).rejects.toThrow();
    expect(await db.user.count({ where: { role: "SUPER_ADMIN" } })).toBe(2);
  });
});
