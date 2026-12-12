import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG } from "./helpers";
import { changePassword, getSessionUser, login, resetPasswordByAdmin } from "@/server/auth";
import { listAuditEvents } from "@/server/audit-viewer";
import { passwordProblems } from "@/lib/password";
import { ForbiddenError } from "@/lib/rbac";
import { resetRateLimits } from "@/lib/ratelimit";

const meta = { ip: "local", userAgent: "vitest" };
let admin: { id: string; role: "SUPER_ADMIN" };

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

async function employeeLogin() {
  const u = await makeUser("EMPLOYEE");
  const s = await login(u.username, STRONG, meta, db);
  return { u, username: u.username, token: s.token };
}

describe("password change", () => {
  it("needs the right current password, a strong different new one, and revokes sessions", async () => {
    resetRateLimits();
    const { u, token } = await employeeLogin();
    await expect(changePassword(u.id, "wrong-password", "Newer#Pass2026x", db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(changePassword(u.id, STRONG, "weak", db)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await expect(changePassword(u.id, STRONG, STRONG, db)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await changePassword(u.id, STRONG, "Newer#Pass2026x", db);
    expect(await getSessionUser(token, db)).toBeNull(); // old session revoked
    await expect(login(u.username, STRONG, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(login(u.username, "Newer#Pass2026x", meta, db)).resolves.toBeTruthy();
  });

  it("rate-limits guessing of the current password", async () => {
    resetRateLimits();
    const { u } = await employeeLogin();
    for (let i = 0; i < 5; i++) await expect(changePassword(u.id, `guess-${i}`, "Newer#Pass2026x", db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(changePassword(u.id, STRONG, "Newer#Pass2026x", db)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});

describe("administrator password reset", () => {
  it("issues a strong one-time temporary password, revokes sessions, forces a change, and is admin-only", async () => {
    resetRateLimits();
    const { u, username, token } = await employeeLogin();
    await expect(resetPasswordByAdmin({ id: u.id, role: "EMPLOYEE" }, u.id, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(resetPasswordByAdmin(admin, admin.id, db)).rejects.toMatchObject({ code: "INVALID" }); // own account: use change-password

    const { temporaryPassword } = await resetPasswordByAdmin(admin, u.id, db);
    expect(passwordProblems(temporaryPassword)).toEqual([]);
    expect(await getSessionUser(token, db)).toBeNull();
    await expect(login(username, STRONG, meta, db)).rejects.toMatchObject({ code: "INVALID" });
    const s = await login(username, temporaryPassword, meta, db);
    expect(s.user.mustChangePassword).toBe(true);

    await changePassword(u.id, temporaryPassword, "Chosen#Pass2026y", db);
    const s2 = await login(username, "Chosen#Pass2026y", meta, db);
    expect(s2.user.mustChangePassword).toBe(false);

    // The temporary password never appears in the audit trail.
    const ev = await db.auditEvent.findMany({ where: { entityId: u.id, action: "auth.password_reset_by_admin" } });
    expect(ev).toHaveLength(1);
    expect(JSON.stringify(ev.map((e) => ({ ...e, id: e.id.toString() })))).not.toContain(temporaryPassword);
  });

  it("refuses to reset a suspended or unknown account", async () => {
    const sus = await makeUser("EMPLOYEE");
    await db.user.update({ where: { id: sus.id }, data: { status: "SUSPENDED" } });
    await expect(resetPasswordByAdmin(admin, sus.id, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(resetPasswordByAdmin(admin, "nope", db)).rejects.toMatchObject({ code: "INVALID" });
  });
});

describe("audit log viewer", () => {
  it("is Super-Admin only, filters, paginates by keyset, and rejects malformed filters", async () => {
    await expect(listAuditEvents({ role: "EMPLOYEE" }, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
    const all = await listAuditEvents(admin, {}, db);
    expect(all.events.length).toBeGreaterThan(0);
    const failed = await listAuditEvents(admin, { result: "FAILED" }, db);
    expect(failed.events.every((e) => e.result === "FAILED")).toBe(true);
    const logins = await listAuditEvents(admin, { action: "AUTH.LOGIN" }, db); // case-insensitive
    expect(logins.events.every((e) => e.action.toLowerCase().includes("auth.login"))).toBe(true);
    if (all.nextBefore) {
      const older = await listAuditEvents(admin, { before: all.nextBefore }, db);
      expect(older.events.every((e) => BigInt(e.id) < BigInt(all.nextBefore!))).toBe(true);
    }
    await expect(listAuditEvents(admin, { before: "1; DROP TABLE" }, db)).rejects.toThrow();
    await expect(listAuditEvents(admin, { from: "yesterday" }, db)).rejects.toThrow();
  });
});
