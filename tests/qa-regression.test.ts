import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { acceptInvitation, inviteEmployee } from "@/server/invitations";
import { createTask, myTasks, myWorksheets, setTaskStatus, submitWorksheet } from "@/server/tasks";
import { approveEntry } from "@/server/ledger";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };

async function employeeLogin(name: string) {
  const emp = await createEmployee(admin, { name, email: `${uniq("e")}@example.test` }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("emp"), password: STRONG, confirmPassword: STRONG }, null, db);
  return { emp, user: { id: u.id, role: "EMPLOYEE" as const }, token: inv.token, invitationId: inv.invitationId };
}

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("regression: authorization happens before any lookup", () => {
  it("an employee approving a non-existent or real entry gets Forbidden, never 'not found'", async () => {
    const e = await makeUser("EMPLOYEE");
    await expect(approveEntry({ id: e.id, role: "EMPLOYEE" }, "no-such-entry", db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("regression: invitation links (live QA)", () => {
  it("is single use, expires, and the token is never stored in plain text", async () => {
    const a = await employeeLogin("Single Use");
    await expect(acceptInvitation({ token: a.token, name: "Evil", username: uniq("evil"), password: STRONG, confirmPassword: STRONG }, null, db)).rejects.toMatchObject({ code: "TOKEN" });
    const stored = await db.invitation.findUniqueOrThrow({ where: { id: a.invitationId } });
    expect(JSON.stringify(stored)).not.toContain(a.token);

    const emp = await createEmployee(admin, { name: "Late Joiner", email: `${uniq("l")}@example.test` }, db);
    const inv = await inviteEmployee(admin, emp.id, db);
    await db.invitation.update({ where: { id: inv.invitationId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(acceptInvitation({ token: inv.token, name: "Late", username: uniq("late"), password: STRONG, confirmPassword: STRONG }, null, db)).rejects.toMatchObject({ code: "TOKEN" });
  });

  it("rejects a tampered token and a weak password without consuming the invitation", async () => {
    const emp = await createEmployee(admin, { name: "Careful", email: `${uniq("c")}@example.test` }, db);
    const inv = await inviteEmployee(admin, emp.id, db);
    const tampered = inv.token.slice(0, -1) + (inv.token.endsWith("A") ? "B" : "A");
    await expect(acceptInvitation({ token: tampered, name: "X Y", username: uniq("t"), password: STRONG, confirmPassword: STRONG }, null, db)).rejects.toThrow();
    await expect(acceptInvitation({ token: inv.token, name: "X Y", username: uniq("w"), password: "weak", confirmPassword: "weak" }, null, db)).rejects.toThrow();
    const ok = await acceptInvitation({ token: inv.token, name: "Careful One", username: uniq("ok"), password: STRONG, confirmPassword: STRONG }, null, db);
    expect(ok.id).toBeTruthy(); // still usable after the failed attempts
  });
});

describe("regression: employees cannot touch each other's records (IDOR)", () => {
  it("cannot read or update another employee's tasks and worksheets", async () => {
    const a = await employeeLogin("Employee A");
    const b = await employeeLogin("Employee B");
    const t = await createTask(admin, { title: "A only task", assigneeId: a.emp.id }, db);
    await expect(setTaskStatus(b.user, t.id, "DONE", db)).rejects.toThrow();
    expect((await myTasks(b.user, db)).some((x) => x.id === t.id)).toBe(false);
    expect((await myTasks(a.user, db)).some((x) => x.id === t.id)).toBe(true);
    await setTaskStatus(a.user, t.id, "IN_PROGRESS", db);

    const today = new Date().toISOString().slice(0, 10);
    await submitWorksheet(a.user, { date: today, hours: "5", summary: "A worked on site" }, db);
    expect((await myWorksheets(b.user, db)).length).toBe(0);
    expect((await myWorksheets(a.user, db)).length).toBe(1);
  });

  it("ignores attempts to set status or owner through the worksheet payload", async () => {
    const a = await employeeLogin("Employee C");
    const b = await employeeLogin("Employee D");
    const today = new Date().toISOString().slice(0, 10);
    await submitWorksheet(a.user, { date: today, hours: "4", summary: "<b>text</b>", status: "APPROVED", employeeId: b.emp.id }, db);
    const mine = await myWorksheets(a.user, db);
    expect(mine[0]!.status).toBe("SUBMITTED");
    expect(await myWorksheets(b.user, db)).toHaveLength(0);
  });
});
