import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG, uniq } from "./helpers";
import { decideRegistration, pendingRegistrations, registerEmployee, unreadNotifications } from "@/server/registrations";
import { login } from "@/server/auth";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };
const meta = { ip: null, userAgent: null };

const form = (over: Record<string, unknown> = {}) => {
  const u = uniq("reg");
  return { name: "Test Draftsman", username: u, email: `${u}@example.test`, phone: "0300-1234567", jobRole: "AutoCAD 2D", password: STRONG, confirmPassword: STRONG, ...over };
};

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  await db.installation.upsert({ where: { id: 1 }, create: { id: 1, initialized: true }, update: { initialized: true } });
});

describe("employee self-registration", () => {
  it("creates a PENDING employee, notifies the admin, and blocks sign-in until approval", async () => {
    const f = form();
    await registerEmployee(f, "10.0.0.1", db);
    const u = await db.user.findUniqueOrThrow({ where: { username: f.username }, include: { employeeOf: true } });
    expect(u.role).toBe("EMPLOYEE");
    expect(u.status).toBe("PENDING_APPROVAL");
    expect(u.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(u.employeeOf?.status).toBe("SUSPENDED");
    expect((await unreadNotifications(admin, db)).some((n) => n.title.includes("Test Draftsman"))).toBe(true);
    await expect(login(f.username, STRONG, meta, db)).rejects.toMatchObject({ code: "PENDING" });
    // wrong password must NOT reveal the status
    await expect(login(f.username, "Wrong-Password#1", meta, db)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("can never create an admin: role/status in the request are ignored", async () => {
    const f = form({ role: "SUPER_ADMIN", status: "ACTIVE" });
    await registerEmployee(f, "10.0.0.2", db);
    const u = await db.user.findUniqueOrThrow({ where: { username: f.username } });
    expect(u.role).toBe("EMPLOYEE");
    expect(u.status).toBe("PENDING_APPROVAL");
  });

  it("rejects duplicates, weak passwords and mismatched confirmation", async () => {
    const f = form();
    await registerEmployee(f, "10.0.0.3", db);
    await expect(registerEmployee(form({ username: f.username }), "10.0.0.3", db)).rejects.toThrow(/already registered/);
    await expect(registerEmployee(form({ email: f.email }), "10.0.0.3", db)).rejects.toThrow(/already registered/);
    await expect(registerEmployee(form({ password: "short", confirmPassword: "short" }), "10.0.0.3", db)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await expect(registerEmployee(form({ confirmPassword: "Different#Pass1" }), "10.0.0.3", db)).rejects.toThrow();
  });

  it("is rate limited per address", async () => {
    for (let i = 0; i < 5; i++) await registerEmployee(form(), "10.9.9.9", db);
    await expect(registerEmployee(form(), "10.9.9.9", db)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});

describe("approval workflow", () => {
  it("approve -> can sign in; reject -> denied; only a Super Admin may decide", async () => {
    const a = form();
    const r = form();
    await registerEmployee(a, "10.1.0.1", db);
    await registerEmployee(r, "10.1.0.2", db);
    const ua = await db.user.findUniqueOrThrow({ where: { username: a.username } });
    const ur = await db.user.findUniqueOrThrow({ where: { username: r.username } });

    const emp = await makeUser("EMPLOYEE");
    await expect(decideRegistration({ id: emp.id, role: "EMPLOYEE" }, ua.id, "APPROVE", db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(pendingRegistrations({ id: emp.id, role: "EMPLOYEE" }, db)).rejects.toBeInstanceOf(ForbiddenError);

    await decideRegistration(admin, ua.id, "APPROVE", db);
    await decideRegistration(admin, ur.id, "REJECT", db);

    const session = await login(a.username, STRONG, meta, db);
    expect(session.user.role).toBe("EMPLOYEE");
    await expect(login(r.username, STRONG, meta, db)).rejects.toMatchObject({ code: "REJECTED" });
    expect((await db.employee.findUniqueOrThrow({ where: { userId: ua.id } })).status).toBe("ACTIVE");
    // an approved (ACTIVE) account is no longer a registration; deciding again is "not found"
    await expect(decideRegistration(admin, ua.id, "REJECT", db)).rejects.toMatchObject({ code: "P2025" });
  });

  it("a deactivated account is denied after the correct password", async () => {
    const f = form();
    await registerEmployee(f, "10.2.0.1", db);
    const u = await db.user.findUniqueOrThrow({ where: { username: f.username } });
    await decideRegistration(admin, u.id, "APPROVE", db);
    await db.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } });
    await expect(login(f.username, STRONG, meta, db)).rejects.toMatchObject({ code: "SUSPENDED" });
  });
});
