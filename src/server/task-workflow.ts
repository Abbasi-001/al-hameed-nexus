import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { readStored, removeStored, saveDocument, StorageError } from "@/lib/storage";
import { cleanName } from "@/server/documents";
import { actorName, employeeFor, notifyTaskParty, WorkError } from "@/server/tasks";
import { createHash } from "node:crypto";

type Actor = { id: string; role: Role };

/**
 * A task is visible to SUPER_ADMIN and to its assignee ONLY. Anyone else gets the same NOT_FOUND as a missing id,
 * so task ids of other employees can never be probed.
 */
export async function taskFor(actor: Actor, taskId: string, client: PrismaClient = defaultDb) {
  const task = await client.task.findUnique({ where: { id: taskId } });
  if (!task) throw new WorkError("Task not found", "NOT_FOUND");
  if (actor.role === "SUPER_ADMIN") {
    assertCan(actor.role, "tasks.manage");
    return task;
  }
  assertCan(actor.role, "tasks.view.own");
  const emp = await employeeFor(actor, client);
  if (!emp || task.assigneeId !== emp.id) throw new WorkError("Task not found", "NOT_FOUND");
  return task;
}

export async function taskDetail(actor: Actor, taskId: string, client: PrismaClient = defaultDb) {
  await taskFor(actor, taskId, client);
  return client.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      id: true, title: true, description: true, status: true, priority: true, dueDate: true, progressPct: true, completedAt: true, createdAt: true,
      assignee: { select: { name: true, code: true } },
      project: { select: { code: true, name: true } },
      events: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, actorName: true, fromStatus: true, toStatus: true, progressPct: true, body: true, documentId: true, createdAt: true } },
      documents: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, originalName: true, size: true, mime: true, createdAt: true } },
    },
  });
}

const commentSchema = z.object({ body: z.string().trim().min(1, "Write a comment").max(2000) });

export async function addTaskComment(actor: Actor, taskId: string, raw: unknown, client: PrismaClient = defaultDb) {
  const task = await taskFor(actor, taskId, client);
  const { body } = commentSchema.parse(raw);
  await client.taskEvent.create({ data: { taskId: task.id, actorId: actor.id, actorName: await actorName(actor.id, client), kind: "COMMENT", body } });
  await audit({ userId: actor.id, action: "task.commented", entity: "Task", entityId: task.id }, client);
  await notifyTaskParty(actor, task, "TASK_COMMENT", `New comment on: ${task.title}`, client);
}

const progressSchema = z.object({ progressPct: z.coerce.number().int().min(0).max(100), note: z.string().trim().max(1000).optional() });

/** Progress is a report by the assignee (or admin); status moves TODO -> IN_PROGRESS automatically on the first report. */
export async function reportTaskProgress(actor: Actor, taskId: string, raw: unknown, client: PrismaClient = defaultDb) {
  const task = await taskFor(actor, taskId, client);
  if (task.status === "DONE") throw new WorkError("This task is done. Ask the administrator to reopen it.");
  const { progressPct, note } = progressSchema.parse(raw);
  const name = await actorName(actor.id, client);
  await client.$transaction(async (tx) => {
    const toStatus = task.status === "TODO" && progressPct > 0 ? "IN_PROGRESS" : task.status;
    await tx.task.update({ where: { id: task.id }, data: { progressPct, status: toStatus } });
    if (toStatus !== task.status) await tx.taskEvent.create({ data: { taskId: task.id, actorId: actor.id, actorName: name, kind: "STATUS", fromStatus: task.status, toStatus } });
    await tx.taskEvent.create({ data: { taskId: task.id, actorId: actor.id, actorName: name, kind: "PROGRESS", progressPct, body: note || null } });
  });
  await audit({ userId: actor.id, action: "task.progress", entity: "Task", entityId: task.id, metadata: { progressPct } }, client);
  await notifyTaskParty(actor, task, "TASK_PROGRESS", `${task.title}: ${progressPct}% done`, client);
}

const editSchema = z.object({
  priority: z.enum(["LOW", "NORMAL", "HIGH"]).optional(),
  dueDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((s) => new Date(`${s}T00:00:00.000Z`)), z.literal("").transform(() => null)]).optional(),
  reopen: z.boolean().optional(),
});

/** Admin only: change priority / deadline, or reopen a finished task. Every change is recorded in the history. */
export async function editTask(actor: Actor, taskId: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "tasks.manage");
  const task = await client.task.findUnique({ where: { id: taskId } });
  if (!task) throw new WorkError("Task not found", "NOT_FOUND");
  const d = editSchema.parse(raw);
  const notes: string[] = [];
  const data: Record<string, unknown> = {};
  if (d.priority && d.priority !== task.priority) { data.priority = d.priority; notes.push(`Priority ${task.priority} -> ${d.priority}`); }
  if (d.dueDate !== undefined && (d.dueDate?.getTime() ?? null) !== (task.dueDate?.getTime() ?? null)) { data.dueDate = d.dueDate; notes.push(`Deadline ${task.dueDate?.toISOString().slice(0, 10) ?? "none"} -> ${d.dueDate?.toISOString().slice(0, 10) ?? "none"}`); }
  if (d.reopen && task.status === "DONE") { Object.assign(data, { status: "IN_PROGRESS", completedAt: null, progressPct: Math.min(task.progressPct, 90) }); notes.push("Reopened"); }
  if (!notes.length) return task;
  const name = await actorName(actor.id, client);
  await client.$transaction([
    client.task.update({ where: { id: taskId }, data }),
    client.taskEvent.create({ data: { taskId, actorId: actor.id, actorName: name, kind: "EDITED", body: notes.join("; "), ...(d.reopen && task.status === "DONE" ? { fromStatus: "DONE", toStatus: "IN_PROGRESS" } : {}) } }),
  ]);
  await audit({ userId: actor.id, action: "task.edited", entity: "Task", entityId: taskId, metadata: { notes } }, client);
  await notifyTaskParty(actor, task, "TASK_EDITED", `${task.title}: ${notes.join("; ")}`, client);
}

/** Attach a file to a task. Admin or the assignee; same content sniffing/size limits as every other upload. */
export async function attachToTask(actor: Actor, taskId: string, bytes: Uint8Array, originalName: string, client: PrismaClient = defaultDb) {
  const task = await taskFor(actor, taskId, client);
  const name = cleanName(originalName);
  const saved = await saveDocument(bytes, name);
  try {
    const doc = await client.$transaction(async (tx) => {
      const d = await tx.document.create({
        data: { title: name, originalName: name, mime: saved.mime, ext: saved.ext, size: saved.size, sha256: saved.sha256, storagePath: saved.rel, category: saved.isImage ? "PHOTO" : "GENERAL", projectId: task.projectId, taskId: task.id, uploadedById: actor.id },
      });
      await tx.taskEvent.create({ data: { taskId: task.id, actorId: actor.id, actorName: await actorName(actor.id, tx), kind: "ATTACHMENT", body: name, documentId: d.id } });
      return d;
    });
    await audit({ userId: actor.id, action: "task.attachment_added", entity: "Task", entityId: task.id, metadata: { documentId: doc.id } }, client);
    return doc;
  } catch (e) {
    await removeStored(saved.rel);
    throw e;
  }
}

/** Download a task attachment: only via its own task, so access follows task visibility. SHA-256 re-checked. */
export async function openTaskAttachment(actor: Actor, taskId: string, docId: string, client: PrismaClient = defaultDb) {
  await taskFor(actor, taskId, client);
  const doc = await client.document.findFirst({ where: { id: docId, taskId, deletedAt: null } });
  if (!doc) throw new WorkError("Attachment not found", "NOT_FOUND");
  let bytes: Buffer;
  try {
    bytes = await readStored(doc.storagePath);
  } catch (e) {
    if (e instanceof StorageError) throw e;
    throw new WorkError("The stored file is missing. Restore it from backup.");
  }
  if (createHash("sha256").update(bytes).digest("hex") !== doc.sha256) throw new WorkError("Integrity check failed: the file no longer matches its recorded fingerprint.");
  await audit({ userId: actor.id, action: "document.downloaded", entity: "Document", entityId: doc.id }, client);
  return { doc, bytes };
}
