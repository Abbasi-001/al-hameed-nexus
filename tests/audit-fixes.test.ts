import { beforeAll, describe, expect, it } from "vitest";
import { db, ensureAccounts, makeUser, STRONG, uniq } from "./helpers";
import { createEmployee, setEmployeeStatus } from "@/server/employees";
import { acceptInvitation, inviteEmployee, inviteAdministrator } from "@/server/invitations";
import { registerEmployee } from "@/server/registrations";
import { createTask, setTaskStatus } from "@/server/tasks";
import { dashboardData } from "@/server/dashboard";
import { cleanName } from "@/server/documents";
import { login } from "@/server/auth";
import { initializeInstallation } from "@/server/setup";
import { approveEntry, createEntry } from "@/server/ledger";
import { decideReversal, requestReversal } from "@/server/reversals";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  await ensureAccounts();
  await db.installation.upsert({ where: { id: 1 }, create: { id: 1, initialized: true }, update: { initialized: true } });
});

async function employee(name: string) {
  const emp = await createEmployee(admin, { name, email: `${uniq("e")}@example.test` }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("emp"), password: STRONG, confirmPassword: STRONG }, null, db);
  return { emp, user: { id: u.id, role: "EMPLOYEE" as const } };
}

describe("audit fixes", () => {
  it("dashboard figures need dashboard.view (service-level gate, not just the layout)", async () => {
    const a = await employee("Dash Peek");
    await expect(dashboardData(a.user, "month")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(dashboardData(admin, "month")).resolves.toBeTruthy();
  });

  it("employee status accepts only known values and cannot bypass registration approval", async () => {
    const a = await employee("Status Probe");
    await expect(setEmployeeStatus(admin, a.emp.id, "DELETE_ME", db)).rejects.toThrow();
    const username = uniq("pend");
    await registerEmployee(
      { name: "Pending Person", username, email: `${uniq("p")}@example.test`, phone: "03001234567", jobRole: "Draftsman", password: STRONG, confirmPassword: STRONG },
      uniq("9.9.9."),
      db,
    );
    const pending = await db.user.findUniqueOrThrow({ where: { username } });
    const emp = await db.employee.findFirstOrThrow({ where: { userId: pending.id } });
    await expect(setEmployeeStatus(admin, emp.id, "ACTIVE", db)).rejects.toMatchObject({ name: "WorkError" });
    expect((await db.user.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("PENDING_APPROVAL");
  });

  it("an employee cannot reopen a finished task; the admin can", async () => {
    const a = await employee("Reopen Probe");
    const task = await createTask(admin, { title: "Draw plan", assigneeId: a.emp.id }, db);
    await setTaskStatus(a.user, task.id, "DONE", db);
    await expect(setTaskStatus(a.user, task.id, "IN_PROGRESS", db)).rejects.toMatchObject({ name: "WorkError" });
    await expect(setTaskStatus(admin, task.id, "IN_PROGRESS", db)).resolves.toMatchObject({ status: "IN_PROGRESS" });
  });

  it("an expired lock starts a fresh batch: one wrong guess does not re-lock", async () => {
    const u = await makeUser("EMPLOYEE");
    const meta = { ip: uniq("7.7.7."), userAgent: "t" };
    await db.user.update({ where: { id: u.id }, data: { failedLogins: 5, lockedUntil: new Date(Date.now() - 1000) } });
    await expect(login(u.username, "wrong-password-1", meta, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(login(u.username, "wrong-password-2", meta, db)).rejects.toMatchObject({ code: "INVALID" });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).lockedUntil).toBeNull();
  });

  it("the two-admin cap holds under concurrent invitations", async () => {
    const open = async () =>
      (await db.user.count({ where: { role: "SUPER_ADMIN" } })) +
      (await db.invitation.count({ where: { role: "SUPER_ADMIN", acceptedAt: null, expiresAt: { gt: new Date() } } }));
    const slots = Math.max(0, 2 - (await open()));
    const results = await Promise.allSettled([1, 2, 3, 4].map((i) => inviteAdministrator(admin, `${uniq("cap")}${i}@example.test`, db)));
    expect(results.filter((r) => r.status === "fulfilled").length).toBeLessThanOrEqual(slots);
  });

  it("file names lose control and bidi-override characters", () => {
    expect(cleanName("invoice‮txt.exe")).toBe("invoice_txt.exe");
    expect(cleanName("..\\..\\evil\u007f.pdf")).toBe("evil_.pdf");
  });

  it("setup needs the setup key when NEXUS_SETUP_TOKEN is configured", async () => {
    process.env.NEXUS_SETUP_TOKEN = "test-setup-key-123";
    try {
      await expect(initializeInstallation({ setupKey: "wrong" }, "1.1.1.1", db)).rejects.toMatchObject({ message: "Invalid setup key" });
      await expect(initializeInstallation({}, "1.1.1.1", db)).rejects.toMatchObject({ message: "Invalid setup key" });
      // the right key gets past the key check (then fails on the empty payload, not on the key)
      await expect(initializeInstallation({ setupKey: "test-setup-key-123" }, "1.1.1.2", db)).rejects.not.toMatchObject({ message: "Invalid setup key" });
    } finally {
      delete process.env.NEXUS_SETUP_TOKEN;
    }
  });

  it("whoever entered or requested a reversal cannot approve it", async () => {
    const maker = { id: (await makeUser("EMPLOYEE")).id, role: "SUPER_ADMIN" as const };
    const checker = { id: (await makeUser("EMPLOYEE")).id, role: "SUPER_ADMIN" as const };
    const { entry } = await createEntry(maker, { idempotencyKey: uniq("rev-"), date: "2026-12-01", description: "Advance", lines: [{ accountCode: "1000", debit: "10", credit: "0" }, { accountCode: "4000", debit: "0", credit: "10" }] }, db);
    await approveEntry(checker, entry.id, db);
    const req = await requestReversal(checker, entry.id, "oops", db);
    await expect(decideReversal(maker, req.id, "APPROVE", undefined, db)).rejects.toBeInstanceOf(ForbiddenError); // creator cannot approve undoing their own entry
    await expect(decideReversal(checker, req.id, "APPROVE", undefined, db)).rejects.toBeInstanceOf(ForbiddenError); // requester cannot approve their own request
  });

  it("the database itself refuses TRUNCATE of the ledger and audit tables", async () => {
    for (const t of ["JournalLine", "JournalEntry", "AuditEvent", "TaskEvent", "Document", "ProgressHistory"]) {
      await expect(db.$executeRawUnsafe(`TRUNCATE "${t}" CASCADE`)).rejects.toThrow();
    }
    expect(await db.journalEntry.count()).toBeGreaterThan(0);
  });
});