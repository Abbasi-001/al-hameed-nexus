import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { acceptInvitation, inviteEmployee } from "@/server/invitations";
import { createEmployee, setEmployeeStatus } from "@/server/employees";
import { createProject } from "@/server/projects";
import { createTask, employeeFor, listWorksheets, myTasks, myWorksheets, reviewWorksheet, setTaskStatus, submitWorksheet } from "@/server/tasks";
import { getSessionUser, login } from "@/server/auth";
import { ForbiddenError, can } from "@/lib/rbac";
import { listProjects } from "@/server/projects";

let admin: { id: string; role: "SUPER_ADMIN" };
const STRONG = "Str0ng!Passw0rd#1";
const today = () => new Date().toISOString().slice(0, 10);

async function onboard(name: string) {
  const emp = await createEmployee(admin, { name, email: `${uniq("e")}@example.test`, position: "Site engineer" }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const user = await acceptInvitation({ token: inv.token, name, username: uniq("w"), password: STRONG, confirmPassword: STRONG }, null, db);
  const u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  return { emp, actor: { id: u.id, role: u.role as "EMPLOYEE" } };
}

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("employee login accounts (invitation only)", () => {
  it("creates an EMPLOYEE user linked to the record; link is single-use", async () => {
    const emp = await createEmployee(admin, { name: "Portal Ikram", email: `${uniq("e")}@example.test` }, db);
    const inv = await inviteEmployee(admin, emp.id, db);
    const form = { token: inv.token, name: "Portal Ikram", username: uniq("w"), password: STRONG, confirmPassword: STRONG };
    const user = await acceptInvitation(form, null, db);
    const u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u.role).toBe("EMPLOYEE");
    expect((await db.employee.findUniqueOrThrow({ where: { id: emp.id } })).userId).toBe(u.id);
    await expect(acceptInvitation({ ...form, username: uniq("w") }, null, db)).rejects.toThrow();
    await expect(inviteEmployee(admin, emp.id, db)).rejects.toThrow(/already has a login/);
  });

  it("needs an email, active status and admin rights; does not count against the 2-admin limit", async () => {
    const noEmail = await createEmployee(admin, { name: "No Email" }, db);
    await expect(inviteEmployee(admin, noEmail.id, db)).rejects.toThrow(/email/);
    const left = await createEmployee(admin, { name: "Gone", email: `${uniq("g")}@example.test` }, db);
    await setEmployeeStatus(admin, left.id, "LEFT", db);
    await expect(inviteEmployee(admin, left.id, db)).rejects.toThrow(/active/);
    const emp = await createEmployee(admin, { name: "Perm", email: `${uniq("p")}@example.test` }, db);
    await expect(inviteEmployee({ id: "x", role: "EMPLOYEE" }, emp.id, db)).rejects.toBeInstanceOf(ForbiddenError);
    await onboard("Third Login"); // a third+ non-admin user must still work
  });

  it("suspending an employee disables the login and revokes live sessions", async () => {
    const { emp, actor } = await onboard("Suspend Me");
    const username = (await db.user.findUniqueOrThrow({ where: { id: actor.id } })).username;
    const { token } = await login(username, STRONG, { ip: uniq("ip"), userAgent: null }, db);
    expect(await getSessionUser(token, db)).not.toBeNull();
    await setEmployeeStatus(admin, emp.id, "SUSPENDED", db);
    expect(await getSessionUser(token, db)).toBeNull();
    expect(await employeeFor(actor, db)).toBeNull();
    await expect(submitWorksheet(actor, { date: today(), hours: "8", summary: "should fail now" }, db)).rejects.toMatchObject({ code: "NO_PROFILE" });
  });
});

describe("data isolation: employees see only their own work and no money", () => {
  it("EMPLOYEE role has no finance/project-financial permissions", () => {
    for (const p of ["projects.view", "finance.view", "reports.view", "crm.view", "employees.manage", "tasks.manage", "worksheets.review"] as const) expect(can("EMPLOYEE", p)).toBe(false);
    expect(can("EMPLOYEE", "tasks.view.own")).toBe(true);
  });

  it("cannot call project/finance services", async () => {
    const { actor } = await onboard("Nosy");
    await expect(listProjects(actor, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("sees only own tasks (with project code/name only) and cannot touch others'", async () => {
    const a = await onboard("Alice");
    const b = await onboard("Bob");
    const proj = await createProject(admin, { name: "Secret Budget Site", contractValue: "9000000", budget: "7000000", status: "ACTIVE" }, db);
    const ta = await createTask(admin, { title: "Pour slab", assigneeId: a.emp.id, projectId: proj.id, priority: "HIGH", dueDate: "2030-01-05" }, db);
    const tb = await createTask(admin, { title: "Bob's job", assigneeId: b.emp.id }, db);

    const mine = await myTasks(a.actor, db);
    expect(mine.map((t) => t.id)).toEqual([ta.id]);
    expect(JSON.stringify(mine)).not.toMatch(/9000000|7000000|contractValue|budget/);

    await expect(setTaskStatus(a.actor, tb.id, "DONE", db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await db.task.findUniqueOrThrow({ where: { id: tb.id } })).status).toBe("TODO");
    const done = await setTaskStatus(a.actor, ta.id, "DONE", db);
    expect(done.completedAt).not.toBeNull();
    await expect(setTaskStatus(a.actor, ta.id, "IN_PROGRESS", db)).rejects.toMatchObject({ name: "WorkError" }); // only the admin reopens
    expect((await setTaskStatus({ id: "admin-x", role: "SUPER_ADMIN" }, ta.id, "IN_PROGRESS", db)).completedAt).toBeNull();
    await expect(setTaskStatus(a.actor, ta.id, "HACKED", db)).rejects.toThrow();
    await expect(createTask(a.actor, { title: "self-assign", assigneeId: a.emp.id }, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("tasks can only be assigned to active employees", async () => {
    const emp = await createEmployee(admin, { name: "Inactive" }, db);
    await setEmployeeStatus(admin, emp.id, "LEFT", db);
    await expect(createTask(admin, { title: "Nope task", assigneeId: emp.id }, db)).rejects.toThrow();
  });
});

describe("daily worksheets", () => {
  it("submit → return with note → resubmit → approve → locked", async () => {
    const { emp, actor } = await onboard("Worker");
    const input = { date: today(), hours: "7.5", summary: "Shuttering on first floor" };
    const w = await submitWorksheet(actor, input, db);
    expect(w.status).toBe("SUBMITTED");

    await expect(reviewWorksheet(actor, w.id, "APPROVED", undefined, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reviewWorksheet(admin, w.id, "RETURNED", "", db)).rejects.toThrow(/what to fix/);
    await reviewWorksheet(admin, w.id, "RETURNED", "Add project name", db);
    expect((await myWorksheets(actor, db))[0]?.reviewNote).toBe("Add project name");

    const again = await submitWorksheet(actor, { ...input, hours: "8" }, db);
    expect(again.id).toBe(w.id); // same day = same row
    expect(again.status).toBe("SUBMITTED");
    await reviewWorksheet(admin, w.id, "APPROVED", undefined, db);
    await expect(submitWorksheet(actor, input, db)).rejects.toThrow(/locked/);
    await expect(reviewWorksheet(admin, w.id, "RETURNED", "late", db)).rejects.toMatchObject({ code: "STATE" });
    expect((await listWorksheets(admin, { employeeId: emp.id }, db)).length).toBe(1);
  });

  it("validates hours and dates; employees see only their own sheets", async () => {
    const a = await onboard("Sheet A");
    const b = await onboard("Sheet B");
    for (const hours of ["0", "25", "abc", "-1", "8.555"]) await expect(submitWorksheet(a.actor, { date: today(), hours, summary: "valid summary" }, db)).rejects.toThrow();
    await expect(submitWorksheet(a.actor, { date: "2099-01-01", hours: "8", summary: "future work" }, db)).rejects.toThrow(/future/);
    await expect(submitWorksheet(a.actor, { date: "2020-01-01", hours: "8", summary: "very old one" }, db)).rejects.toThrow(/older/);
    await submitWorksheet(b.actor, { date: today(), hours: "6", summary: "Bob's own report" }, db);
    expect(await myWorksheets(a.actor, db)).toHaveLength(0);
    await expect(listWorksheets(a.actor, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
