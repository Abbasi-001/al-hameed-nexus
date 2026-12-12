import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { notifyAdmins, notifyUser } from "@/server/notifications";
import { audit } from "@/lib/audit";

type Actor = { id: string; role: Role };

export class WorkError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "STATE" | "NO_PROFILE" = "STATE") {
    super(message);
    this.name = "WorkError";
  }
}

/** The employee record behind a logged-in EMPLOYEE (null for anyone else). Ownership is always derived from the session, never from client input. */
export async function employeeFor(actor: Actor, client: PrismaClient = defaultDb) {
  if (actor.role !== "EMPLOYEE") return null;
  const e = await client.employee.findUnique({ where: { userId: actor.id } });
  return e && e.status === "ACTIVE" ? e : null;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").transform((s) => new Date(`${s}T00:00:00.000Z`)).refine((d) => !Number.isNaN(d.getTime()), "Invalid date");
const optId = z.string().optional().transform((v) => (v ? v : null));

export const taskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional().transform((v) => v || null),
  assigneeId: z.string().min(1),
  projectId: optId,
  priority: z.enum(["LOW", "NORMAL", "HIGH"]).default("NORMAL"),
  dueDate: z.union([day, z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
});

export async function createTask(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "tasks.manage");
  const d = taskSchema.parse(raw);
  const emp = await client.employee.findUnique({ where: { id: d.assigneeId } });
  if (!emp || emp.status !== "ACTIVE") throw new WorkError("Choose an active employee", "NOT_FOUND");
  if (d.projectId && !(await client.project.findUnique({ where: { id: d.projectId }, select: { id: true } }))) throw new WorkError("Project not found", "NOT_FOUND");
  const t = await client.$transaction(async (tx) => {
    const created = await tx.task.create({ data: { ...d, createdById: actor.id } });
    await tx.taskEvent.create({ data: { taskId: created.id, actorId: actor.id, actorName: await actorName(actor.id, tx), kind: "CREATED", toStatus: "TODO", body: `Assigned to ${emp.name}` } });
    return created;
  });
  await audit({ userId: actor.id, action: "task.created", entity: "Task", entityId: t.id, metadata: { assigneeId: d.assigneeId } }, client);
  await notifyUser(emp.userId, { kind: "TASK_ASSIGNED", title: `New task: ${t.title}`, link: `/portal/tasks/${t.id}` }, client);
  return t;
}

export async function listTasks(actor: Actor, q: { status?: string; assigneeId?: string; projectId?: string } = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "tasks.manage");
  const where: Prisma.TaskWhereInput = {
    ...(q.status && ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"].includes(q.status) ? { status: q.status as "TODO" } : {}),
    ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
    ...(q.projectId ? { projectId: q.projectId } : {}),
  };
  return client.task.findMany({ where, orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }], take: 300, include: { assignee: { select: { name: true, code: true } }, project: { select: { code: true, name: true } } } });
}

/** Employee's OWN tasks only. Project is reduced to code+name: no financial data ever reaches this payload. */
export async function myTasks(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "tasks.view.own");
  const emp = await employeeFor(actor, client);
  if (!emp) return [];
  return client.task.findMany({
    where: { assigneeId: emp.id },
    orderBy: [{ status: "asc" }, { dueDate: "asc" }],
    take: 200,
    select: { id: true, title: true, description: true, status: true, priority: true, dueDate: true, progressPct: true, project: { select: { code: true, name: true } } },
  });
}

const STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"] as const;

/** Employees may move only their own tasks; admins may move any. */
export async function setTaskStatus(actor: Actor, taskId: string, statusRaw: string, client: PrismaClient = defaultDb) {
  const status = z.enum(STATUSES).parse(statusRaw);
  const task = await client.task.findUnique({ where: { id: taskId } });
  if (!task) throw new WorkError("Task not found", "NOT_FOUND");
  if (actor.role === "SUPER_ADMIN") assertCan(actor.role, "tasks.manage");
  else {
    assertCan(actor.role, "tasks.view.own");
    const emp = await employeeFor(actor, client);
    if (!emp || task.assigneeId !== emp.id) throw new WorkError("Task not found", "NOT_FOUND"); // never reveal other people's task ids
  }
  if (task.status === status) return task;
  if (task.status === "DONE" && actor.role !== "SUPER_ADMIN") throw new WorkError("This task is finished. Ask the administrator to reopen it.", "STATE");
  const t =await client.$transaction(async (tx) => {
    const u = await tx.task.update({ where: { id: taskId }, data: { status, completedAt: status === "DONE" ? new Date() : null, ...(status === "DONE" ? { progressPct: 100 } : {}) } });
    await tx.taskEvent.create({ data: { taskId, actorId: actor.id, actorName: await actorName(actor.id, tx), kind: "STATUS", fromStatus: task.status, toStatus: status, progressPct: status === "DONE" ? 100 : null } });
    return u;
  });
  await audit({ userId: actor.id, action: "task.status", entity: "Task", entityId: taskId, metadata: { status } }, client);
  await notifyTaskParty(actor, task, "TASK_STATUS", `${task.title}: ${status.replace("_", " ").toLowerCase()}`, client);
  return t;
}

/** Tell the other side: the assignee when an administrator acts, the administrators when the assignee acts. */
export async function notifyTaskParty(actor: Actor, task: { id: string; title: string; assigneeId: string }, kind: string, title: string, client: PrismaClient = defaultDb) {
  if (actor.role === "SUPER_ADMIN") {
    const emp = await client.employee.findUnique({ where: { id: task.assigneeId }, select: { userId: true } });
    await notifyUser(emp?.userId, { kind, title, link: `/portal/tasks/${task.id}` }, client);
  } else {
    await notifyAdmins({ kind, title, link: `/dashboard/tasks/${task.id}` }, client);
  }
}

export async function actorName(userId: string, client: Prisma.TransactionClient | PrismaClient): Promise<string> {
  return (await client.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "Unknown";
}

export const worksheetSchema = z.object({
  date: day,
  hours: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Hours like 8 or 7.5").refine((h) => Number(h) > 0 && Number(h) <= 24, "Hours must be between 0 and 24"),
  summary: z.string().trim().min(5).max(2000),
  projectId: optId,
});

/** Submit (or resubmit) a daily report. Locked once approved; not for the future; at most 7 days back. */
export async function submitWorksheet(actor: Actor, raw: unknown, client: PrismaClient = defaultDb, now = new Date()) {
  assertCan(actor.role, "worksheets.submit.own");
  const emp = await employeeFor(actor, client);
  if (!emp) throw new WorkError("No active employee profile is linked to this login", "NO_PROFILE");
  const d = worksheetSchema.parse(raw);
  if (d.date.getTime() > now.getTime() + 24 * 3600_000) throw new WorkError("Cannot report for a future date");
  if (now.getTime() - d.date.getTime() > 8 * 24 * 3600_000) throw new WorkError("Reports older than 7 days must be requested from an administrator");
  // A report may reference only a project the employee is assigned to (same answer as "missing" otherwise).
  if (d.projectId && !(await client.projectAssignment.findFirst({ where: { employeeId: emp.id, projectId: d.projectId, endedAt: null }, select: { id: true } }))) throw new WorkError("Project not found", "NOT_FOUND");
  const existing = await client.worksheet.findUnique({ where: { employeeId_date: { employeeId: emp.id, date: d.date } } });
  if (existing?.status === "APPROVED") throw new WorkError("This report is already approved and locked");
  const data = { hours: d.hours, summary: d.summary, projectId: d.projectId, status: "SUBMITTED" as const, reviewNote: null, reviewedById: null, reviewedAt: null };
  const w = existing
    ? await client.worksheet.update({ where: { id: existing.id }, data })
    : await client.worksheet.create({ data: { ...data, employeeId: emp.id, date: d.date } });
  await audit({ userId: actor.id, action: existing ? "worksheet.resubmitted" : "worksheet.submitted", entity: "Worksheet", entityId: w.id }, client);
  await notifyAdmins({ kind: "WORKSHEET_SUBMITTED", title: `Daily report from ${emp.name} (${d.date.toISOString().slice(0, 10)})`, link: "/dashboard/worksheets" }, client);
  return w;
}

export async function myWorksheets(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "worksheets.submit.own");
  const emp = await employeeFor(actor, client);
  if (!emp) return [];
  return client.worksheet.findMany({ where: { employeeId: emp.id }, orderBy: { date: "desc" }, take: 30, select: { id: true, date: true, hours: true, summary: true, status: true, reviewNote: true, project: { select: { code: true, name: true } } } });
}

export async function listWorksheets(actor: Actor, q: { status?: string; employeeId?: string } = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "worksheets.review");
  const where: Prisma.WorksheetWhereInput = {
    ...(q.status && ["SUBMITTED", "APPROVED", "RETURNED"].includes(q.status) ? { status: q.status as "SUBMITTED" } : {}),
    ...(q.employeeId ? { employeeId: q.employeeId } : {}),
  };
  return client.worksheet.findMany({ where, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 200, include: { employee: { select: { name: true, code: true } }, project: { select: { code: true, name: true } } } });
}

export async function reviewWorksheet(actor: Actor, id: string, decision: "APPROVED" | "RETURNED", note: string | undefined, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "worksheets.review");
  const n = (note ?? "").trim();
  if (decision === "RETURNED" && n.length < 3) throw new WorkError("Tell the employee what to fix");
  const sheet = await client.worksheet.findUnique({ where: { id }, select: { date: true, employee: { select: { userId: true } } } });
  const r = await client.worksheet.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: decision, reviewNote: n || null, reviewedById: actor.id, reviewedAt: new Date() } });
  if (r.count !== 1) throw new WorkError("Only submitted reports can be reviewed", "STATE");
  await audit({ userId: actor.id, action: `worksheet.${decision.toLowerCase()}`, entity: "Worksheet", entityId: id }, client);
  if (sheet) await notifyUser(sheet.employee.userId, { kind: "WORKSHEET_REVIEWED", title: `Your report for ${sheet.date.toISOString().slice(0, 10)} was ${decision === "APPROVED" ? "approved" : "returned"}`, body: n || undefined, link: "/portal" }, client);
}
