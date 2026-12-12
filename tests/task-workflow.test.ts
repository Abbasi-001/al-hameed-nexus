import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { acceptInvitation, inviteEmployee } from "@/server/invitations";
import { createTask, setTaskStatus } from "@/server/tasks";
import { addTaskComment, attachToTask, editTask, openTaskAttachment, reportTaskProgress, taskDetail } from "@/server/task-workflow";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

async function employee(name: string) {
  const emp = await createEmployee(admin, { name, email: `${uniq("e")}@example.test` }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("emp"), password: STRONG, confirmPassword: STRONG }, null, db);
  return { emp, user: { id: u.id, role: "EMPLOYEE" as const } };
}

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("task workflow", () => {
  it("records creation, progress, comments, status and attachments in an append-only history", async () => {
    const a = await employee("Worker A");
    const t = await createTask(admin, { title: "Draw plan", assigneeId: a.emp.id, priority: "HIGH", dueDate: "2027-01-15" }, db);

    await reportTaskProgress(a.user, t.id, { progressPct: 40, note: "Ground floor done" }, db);
    await addTaskComment(a.user, t.id, { body: "Need the survey file" }, db);
    await addTaskComment(admin, t.id, { body: "Sent by email" }, db);
    const doc = await attachToTask(a.user, t.id, PNG, "plan.png", db);
    await setTaskStatus(a.user, t.id, "DONE", db);

    const d = await taskDetail(a.user, t.id, db);
    expect(d.status).toBe("DONE");
    expect(d.progressPct).toBe(100);
    expect(d.events.map((e) => e.kind)).toEqual(["CREATED", "STATUS", "PROGRESS", "COMMENT", "COMMENT", "ATTACHMENT", "STATUS"]);
    expect(d.documents).toHaveLength(1);
    const { bytes } = await openTaskAttachment(admin, t.id, doc.id, db);
    expect(bytes.length).toBe(PNG.length);

    // history cannot be rewritten, even with direct SQL access
    await expect(db.taskEvent.update({ where: { id: d.events[0]!.id }, data: { body: "tampered" } })).rejects.toThrow();
    await expect(db.taskEvent.deleteMany({ where: { taskId: t.id } })).rejects.toThrow();
  });

  it("an employee cannot see, comment on, progress, attach to or download from someone else's task", async () => {
    const a = await employee("Owner");
    const b = await employee("Other");
    const t = await createTask(admin, { title: "Private job", assigneeId: a.emp.id }, db);
    const doc = await attachToTask(a.user, t.id, PNG, "a.png", db);
    await expect(taskDetail(b.user, t.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(addTaskComment(b.user, t.id, { body: "hi" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(reportTaskProgress(b.user, t.id, { progressPct: 50 }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(attachToTask(b.user, t.id, PNG, "b.png", db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(openTaskAttachment(b.user, t.id, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // right task id with a document id from a different task also 404s
    const t2 = await createTask(admin, { title: "Other job", assigneeId: b.emp.id }, db);
    await expect(openTaskAttachment(b.user, t2.id, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("validates input and only admins may change priority/deadline or reopen", async () => {
    const a = await employee("Edit Test");
    const t = await createTask(admin, { title: "Edit me", assigneeId: a.emp.id }, db);
    await expect(reportTaskProgress(a.user, t.id, { progressPct: 120 }, db)).rejects.toThrow();
    await expect(addTaskComment(a.user, t.id, { body: "   " }, db)).rejects.toThrow();
    await expect(editTask(a.user, t.id, { priority: "LOW" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await editTask(admin, t.id, { priority: "LOW", dueDate: "2027-03-01" }, db);
    await setTaskStatus(a.user, t.id, "DONE", db);
    await expect(reportTaskProgress(a.user, t.id, { progressPct: 10 }, db)).rejects.toThrow(/done/);
    await editTask(admin, t.id, { reopen: true }, db);
    const d = await taskDetail(admin, t.id, db);
    expect(d.status).toBe("IN_PROGRESS");
    expect(d.priority).toBe("LOW");
    expect(d.events.some((e) => e.kind === "EDITED" && e.body?.includes("Reopened"))).toBe(true);
  });

  it("the DB rejects progress outside 0-100", async () => {
    const a = await employee("Range");
    const t = await createTask(admin, { title: "Range", assigneeId: a.emp.id }, db);
    await expect(db.task.update({ where: { id: t.id }, data: { progressPct: 101 } })).rejects.toThrow();
  });
});
