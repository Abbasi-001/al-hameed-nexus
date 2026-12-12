import { beforeAll, describe, expect, it } from "vitest";
import { db, ensureAccounts, makeUser, STRONG, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { acceptInvitation, inviteEmployee } from "@/server/invitations";
import { assignEmployee, createProject, unassignEmployee } from "@/server/projects";
import { setEmployeeGrants } from "@/server/employee-access";
import { financeProjectChoices, myEntries, recordMyEntry } from "@/server/employee-finance";
import { approveEntry, createEntry, rejectEntry } from "@/server/ledger";
import { recordQuickEntry } from "@/server/finance";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };
let admin2: { id: string; role: "SUPER_ADMIN" };

async function employee(name: string, grant = true) {
  const emp = await createEmployee(admin, { name, email: `${uniq("e")}@example.test` }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("emp"), password: STRONG, confirmPassword: STRONG }, null, db);
  if (grant) await setEmployeeGrants(admin, emp.id, ["finance.enter.own"], db);
  return { emp, user: { id: u.id, role: "EMPLOYEE" as const } };
}
const project = (name: string) => createProject(admin, { name, contractValue: "5000000", budget: "3000000" }, db);
const entry = (over: Record<string, unknown> = {}) => ({ kind: "expense", type: "MATERIAL", method: "CASH", amount: "1500.50", date: new Date().toISOString().slice(0, 10), description: "Cement bags", idempotencyKey: uniq("emp-key-"), ...over });

beforeAll(async () => {
  await ensureAccounts();
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  admin2 = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("employee finance entry (finance.enter.own)", () => {
  it("is refused without the grant, for admins on this path, and right after revocation", async () => {
    const ungranted = await employee("No Grant", false);
    await expect(recordMyEntry(ungranted.user, entry(), db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(myEntries(ungranted.user, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(financeProjectChoices(ungranted.user, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(recordMyEntry(admin, entry(), db)).rejects.toBeInstanceOf(ForbiddenError); // admins use the admin screens

    const a = await employee("Revoked Later");
    await expect(recordMyEntry(a.user, entry(), db)).resolves.toMatchObject({ duplicate: false });
    await setEmployeeGrants(admin, a.emp.id, [], db);
    await expect(recordMyEntry(a.user, entry(), db)).rejects.toBeInstanceOf(ForbiddenError); // live check, no cache
    await expect(myEntries(a.user, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("the grant cannot be used to obtain approval or admin finance permissions", async () => {
    const a = await employee("Escalate");
    await expect(setEmployeeGrants(admin, a.emp.id, ["finance.enter.own", "finance.approve"], db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setEmployeeGrants(a.user, a.emp.id, ["finance.enter.own"], db)).rejects.toBeInstanceOf(ForbiddenError);
    // the admin-side service stays closed to employees even with the grant
    await expect(recordQuickEntry(a.user, entry(), db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("every submitted entry is PENDING_APPROVAL, owned by the employee, and only another admin can decide it", async () => {
    const a = await employee("Accountant");
    const r = await recordMyEntry(a.user, entry(), db);
    const row = await db.journalEntry.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.status).toBe("PENDING_APPROVAL");
    expect(row.createdById).toBe(a.user.id);
    expect(row.approvedById).toBeNull();

    await expect(approveEntry(a.user, r.id, db)).rejects.toBeInstanceOf(ForbiddenError); // cannot approve own
    await expect(rejectEntry(a.user, r.id, "no reason needed", db)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db.journalEntry.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("PENDING_APPROVAL");

    await approveEntry(admin2, r.id, db);
    const posted = await db.journalEntry.findUniqueOrThrow({ where: { id: r.id } });
    expect(posted.status).toBe("POSTED");
    expect(posted.approvedById).toBe(admin2.id);

    const r2 = await recordMyEntry(a.user, entry({ description: "Duplicate looking one" }), db);
    await rejectEntry(admin2, r2.id, "duplicate of receipt 12", db);
    expect((await myEntries(a.user, db)).find((e) => e.id === r2.id)?.status).toBe("REJECTED");
  });

  it("an employee sees only their own entries and only assigned projects", async () => {
    const a = await employee("Scope A");
    const b = await employee("Scope B");
    const mine = await project("Assigned Site");
    const other = await project("Secret Site");
    await assignEmployee(admin, mine.id, a.emp.id, "Accountant", db);
    await assignEmployee(admin, other.id, b.emp.id, "Engineer", db);

    expect((await financeProjectChoices(a.user, db)).map((p) => p.id)).toEqual([mine.id]);
    const choices = JSON.stringify(await financeProjectChoices(a.user, db));
    expect(choices).not.toMatch(/Secret Site|contractValue|budget|5000000/);

    await expect(recordMyEntry(a.user, entry({ projectId: other.id }), db)).rejects.toMatchObject({ code: "NOT_FOUND" }); // same answer as a missing id
    await expect(recordMyEntry(a.user, entry({ projectId: "does-not-exist" }), db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const ok = await recordMyEntry(a.user, entry({ projectId: mine.id }), db);
    expect(ok.id).toBeTruthy();

    await recordMyEntry(b.user, entry({ description: "B's private expense" }), db);
    await recordQuickEntry(admin, entry({ description: "Admin entry" }), db);
    const list = await myEntries(a.user, db);
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(ok.id);
    expect(JSON.stringify(list)).not.toMatch(/B's private|Admin entry|approvedById|createdById/);

    await unassignEmployee(admin, mine.id, a.emp.id, db);
    await expect(recordMyEntry(a.user, entry({ projectId: mine.id }), db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await financeProjectChoices(a.user, db)).toEqual([]);
  });

  it("duplicate submits return the original; another user's key never leaks their entry", async () => {
    const a = await employee("Idem A");
    const b = await employee("Idem B");
    const body = entry();
    const results = await Promise.all(Array.from({ length: 5 }, () => recordMyEntry(a.user, body, db)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await db.journalEntry.count({ where: { idempotencyKey: body.idempotencyKey } })).toBe(1);

    await expect(recordMyEntry(b.user, body, db)).rejects.toMatchObject({ code: "STATE" });
    expect(await myEntries(b.user, db)).toEqual([]);
  });

  it("rejects malformed input before anything is written", async () => {
    const a = await employee("Bad Input");
    const before = await db.journalEntry.count({ where: { createdById: a.user.id } });
    for (const bad of [
      entry({ amount: "-5" }), entry({ amount: "0" }), entry({ amount: "abc" }), entry({ amount: "1e9" }), entry({ amount: "1000000000000000" }),
      entry({ kind: "refund" }), entry({ type: "NOPE" }), entry({ description: "x" }), entry({ idempotencyKey: "short" }), entry({ method: "CRYPTO" }),
      { kind: "transfer", from: "CASH", to: "CASH", amount: "10", date: new Date().toISOString().slice(0, 10), description: "same account", idempotencyKey: uniq("t-key-") },
    ]) {
      await expect(recordMyEntry(a.user, bad, db)).rejects.toThrow();
    }
    await expect(recordMyEntry(a.user, null, db)).rejects.toThrow();
    expect(await db.journalEntry.count({ where: { createdById: a.user.id } })).toBe(before);
  });

  it("admin path is unchanged: employees cannot call createEntry, and a replayed key from another user is refused", async () => {
    const a = await employee("Admin Path");
    await expect(createEntry(a.user, { idempotencyKey: uniq("x-key-"), date: "2026-12-01", description: "nope", lines: [{ accountCode: "1000", debit: "1", credit: "0" }, { accountCode: "4000", debit: "0", credit: "1" }] }, db)).rejects.toBeInstanceOf(ForbiddenError);
    const mine = await recordQuickEntry(admin, entry(), db);
    await expect(recordQuickEntry(admin2, { ...entry(), idempotencyKey: mine.entry.idempotencyKey }, db)).rejects.toMatchObject({ code: "STATE" });
    await expect(recordQuickEntry(admin, entry({ projectId: "deleted-project" }), db)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("cancelled projects are not selectable and not accepted", async () => {
    const a = await employee("Cancelled Proj");
    const p = await project("Cancelled Site");
    await assignEmployee(admin, p.id, a.emp.id, "Accountant", db);
    await db.project.update({ where: { id: p.id }, data: { status: "CANCELLED" } });
    expect(await financeProjectChoices(a.user, db)).toEqual([]);
    await expect(recordMyEntry(a.user, entry({ projectId: p.id }), db)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses absurd dates and a deactivated employee record", async () => {
    const a = await employee("Dates");
    for (const date of ["1900-01-01", "9999-12-31", "2026-13-45", "yesterday", "2026-1-1", ""]) await expect(recordMyEntry(a.user, entry({ date }), db)).rejects.toThrow();
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
    await expect(recordMyEntry(a.user, entry({ date: old }), db)).rejects.toThrow();
    await db.employee.update({ where: { id: a.emp.id }, data: { status: "SUSPENDED" } });
    await expect(recordMyEntry(a.user, entry(), db)).rejects.toBeInstanceOf(ForbiddenError); // login active, employee record not
  });
});