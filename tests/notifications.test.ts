import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { acceptInvitation, inviteEmployee } from "@/server/invitations";
import { createTask, reviewWorksheet, setTaskStatus, submitWorksheet } from "@/server/tasks";
import { addTaskComment, editTask, reportTaskProgress } from "@/server/task-workflow";
import { markMyNotificationsRead, myNotifications } from "@/server/notifications";

let admin: { id: string; role: "SUPER_ADMIN" };

async function employee(name: string, position?: string) {
  const emp = await createEmployee(admin, { name, position, email: `${uniq("e")}@example.test` }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("emp"), password: STRONG, confirmPassword: STRONG }, null, db);
  return { emp, user: { id: u.id, role: "EMPLOYEE" as const } };
}

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("task and worksheet notifications", () => {
  it("any employee, whatever the job title, can be assigned any custom task and is told about it", async () => {
    const a = await employee("Any Title A", "Cost estimation duties");
    const b = await employee("Any Title B", "AutoCAD 2D");
    const t = await createTask(admin, { title: "Site photos", description: "Take 20 photos", assigneeId: a.emp.id }, db);
    expect((await myNotifications(a.user, db)).rows.map((r) => r.title)).toEqual([`New task: ${t.title}`]);
    expect((await myNotifications(b.user, db)).rows).toHaveLength(0); // other employees see nothing
  });

  it("tells the assignee when the admin acts and the admins when the assignee acts", async () => {
    const a = await employee("Notify A");
    const t = await createTask(admin, { title: "Draft BOQ", assigneeId: a.emp.id }, db);
    const before = (await myNotifications(admin, db)).unread;
    await reportTaskProgress(a.user, t.id, { progressPct: 30 }, db);
    await addTaskComment(a.user, t.id, { body: "Question about scope" }, db);
    expect((await myNotifications(admin, db)).unread).toBe(before + 2);
    await addTaskComment(admin, t.id, { body: "See the drawing" }, db);
    await editTask(admin, t.id, { priority: "HIGH" }, db);
    await setTaskStatus(admin, t.id, "BLOCKED", db);
    const kinds = (await myNotifications(a.user, db)).rows.map((r) => r.kind);
    expect(kinds).toEqual(expect.arrayContaining(["TASK_ASSIGNED", "TASK_COMMENT", "TASK_EDITED", "TASK_STATUS"]));
  });

  it("worksheet submit notifies admins; review notifies only the author", async () => {
    const a = await employee("Sheet A");
    const b = await employee("Sheet B");
    const before = (await myNotifications(admin, db)).unread;
    const day = new Date().toISOString().slice(0, 10);
    const w = await submitWorksheet(a.user, { date: day, hours: "8", summary: "Surveyed the site" }, db);
    expect((await myNotifications(admin, db)).unread).toBe(before + 1);
    await reviewWorksheet(admin, w.id, "RETURNED", "Add the plot number", db);
    const mine = (await myNotifications(a.user, db)).rows.find((r) => r.kind === "WORKSHEET_REVIEWED");
    expect(mine?.title).toContain("returned");
    expect(mine?.body).toBe("Add the plot number");
    expect((await myNotifications(b.user, db)).rows).toHaveLength(0);
  });

  it("mark-read touches only the caller's own notices", async () => {
    const a = await employee("Read A");
    const b = await employee("Read B");
    await createTask(admin, { title: "T1", assigneeId: a.emp.id }, db);
    await createTask(admin, { title: "T2", assigneeId: b.emp.id }, db);
    expect(await markMyNotificationsRead(a.user, db)).toBe(1);
    expect((await myNotifications(a.user, db)).unread).toBe(0);
    expect((await myNotifications(b.user, db)).unread).toBe(1);
  });
});