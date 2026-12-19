import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan, can, ForbiddenError } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { hasBlueTick } from "@/lib/verified";
import { detectFile, removeStored, saveDocument } from "@/lib/storage";
import { notifyAdmins, notifyUser } from "@/server/notifications";
import { WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

export const CHAT_MAX_BODY = 2000;
/** Kept under the 4.5 MB request limit of serverless hosting, so the same limit works everywhere. */
export const CHAT_MAX_FILE = 4 * 1024 * 1024;
export const CHAT_WINDOW = 100;

const bodyField = z.string().max(CHAT_MAX_BODY, `Keep the message under ${CHAT_MAX_BODY} characters`);

/**
 * Which conversation: `null` is the company-wide team room; a user id is that employee's private
 * conversation with the administrators (every administrator sees and answers it).
 */
export type ChatThread = string | null;

export interface ChatMessageView {
  id: string;
  createdAt: string;
  deleted: boolean;
  body: string;
  author: { id: string; name: string; role: Role; verified: boolean };
  file: { name: string; mime: string; size: number; isImage: boolean } | null;
}

async function assertActive(actor: Actor, client: PrismaClient) {
  assertCan(actor.role, "chat.use");
  const u = await client.user.findUnique({ where: { id: actor.id }, select: { status: true } });
  if (!u || u.status !== "ACTIVE") throw new ForbiddenError();
}

/** Employees reach only the team room and their own private conversation; administrators reach every conversation. */
async function assertThread(actor: Actor, thread: ChatThread, client: PrismaClient) {
  await assertActive(actor, client);
  if (thread === null) return;
  if (can(actor.role, "chat.moderate")) {
    const owner = await client.user.findUnique({ where: { id: thread }, select: { role: true } });
    if (!owner || owner.role !== "EMPLOYEE") throw new WorkError("Conversation not found", "NOT_FOUND");
    return;
  }
  if (thread !== actor.id) throw new ForbiddenError("You can open only your own conversation with the administrators");
}

/** Text and/or one allowed file (PDF, image, DOCX, XLSX; checked by content, 4 MB). */
export async function sendMessage(actor: Actor, input: { body?: string; file?: { bytes: Uint8Array; name: string } | null; thread?: ChatThread }, client: PrismaClient = defaultDb): Promise<ChatMessageView> {
  const thread = input.thread ?? null;
  await assertThread(actor, thread, client);
  const body = bodyField.parse((input.body ?? "").trim());
  const file = input.file && input.file.bytes.length > 0 ? input.file : null;
  if (!body && !file) throw new WorkError("Write a message or attach a file");
  let stored: Awaited<ReturnType<typeof saveDocument>> | null = null;
  if (file) {
    if (file.bytes.length > CHAT_MAX_FILE) throw new WorkError("The file is larger than 4 MB");
    if (!detectFile(file.bytes, file.name)) throw new WorkError("Allowed files: PDF, PNG, JPEG, WebP, DOCX, XLSX");
    stored = await saveDocument(file.bytes, file.name, { folder: "chat", maxBytes: CHAT_MAX_FILE });
  }
  const safeName = file ? file.name.replace(/[\\/\u0000-\u001f"<>|:*?]/g, "_").slice(0, 120) || `file.${stored!.ext}` : null;
  const row = await client.chatMessage.create({
    data: { authorId: actor.id, threadUserId: thread, body, filePath: stored?.rel ?? null, fileName: safeName, fileMime: stored?.mime ?? null, fileSize: stored?.size ?? null },
    include: { author: { select: { id: true, name: true, role: true, verifiedAt: true } } },
  });
  if (thread !== null) {
    const preview = body ? body.slice(0, 140) : `Sent a file: ${safeName}`;
    if (thread === actor.id) await notifyAdmins({ kind: "chat.private", title: `Message from ${row.author.name}`, body: preview, link: `/dashboard/chat?with=${thread}` }, client);
    else await notifyUser(thread, { kind: "chat.private", title: "New message from the administrator", body: preview, link: "/portal?tab=chat&room=admin" }, client);
  }
  return toView(row);
}

type Row = { id: string; createdAt: Date; deletedAt: Date | null; body: string; fileName: string | null; fileMime: string | null; fileSize: number | null; author: { id: string; name: string; role: Role; verifiedAt: Date | null } };
function toView(r: Row): ChatMessageView {
  return {
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    deleted: Boolean(r.deletedAt),
    body: r.deletedAt ? "" : r.body,
    author: { id: r.author.id, name: r.author.name, role: r.author.role, verified: hasBlueTick(r.author) },
    file: !r.deletedAt && r.fileName && r.fileMime && r.fileSize != null ? { name: r.fileName, mime: r.fileMime, size: r.fileSize, isImage: r.fileMime.startsWith("image/") } : null,
  };
}

/** The latest messages of one conversation, oldest first. */
export async function listMessages(actor: Actor, client: PrismaClient = defaultDb, thread: ChatThread = null): Promise<ChatMessageView[]> {
  await assertThread(actor, thread, client);
  const rows = await client.chatMessage.findMany({
    where: { threadUserId: thread },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: CHAT_WINDOW,
    include: { author: { select: { id: true, name: true, role: true, verifiedAt: true } } },
  });
  return rows.reverse().map(toView);
}

/** For administrators: every employee, with their private conversation's latest message time (newest first). */
export async function adminThreads(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "chat.moderate");
  const [people, last] = await Promise.all([
    client.user.findMany({ where: { role: "EMPLOYEE", status: "ACTIVE" }, select: { id: true, name: true, username: true }, orderBy: { name: "asc" }, take: 500 }),
    client.chatMessage.groupBy({ by: ["threadUserId"], where: { threadUserId: { not: null } }, _max: { createdAt: true } }),
  ]);
  const at = new Map(last.map((l) => [l.threadUserId, l._max.createdAt]));
  return people
    .map((p) => ({ ...p, lastAt: at.get(p.id)?.toISOString() ?? null }))
    .sort((a, b) => (b.lastAt ?? "").localeCompare(a.lastAt ?? "") || a.name.localeCompare(b.name));
}

/** Authors delete their own messages; administrators can delete any. The text is blanked and the file removed; the event is audited. */
export async function deleteMessage(actor: Actor, id: string, client: PrismaClient = defaultDb): Promise<void> {
  await assertActive(actor, client);
  const m = await client.chatMessage.findUnique({ where: { id }, select: { id: true, authorId: true, filePath: true, deletedAt: true } });
  if (!m) throw new WorkError("Message not found", "NOT_FOUND");
  if (m.authorId !== actor.id && !can(actor.role, "chat.moderate")) throw new ForbiddenError("You can delete only your own messages");
  if (m.deletedAt) return;
  await client.$transaction(async (tx) => {
    await tx.chatMessage.update({ where: { id }, data: { body: "", filePath: null, fileName: null, fileMime: null, fileSize: null, deletedAt: new Date(), deletedById: actor.id } });
    await audit({ userId: actor.id, action: m.authorId === actor.id ? "chat.delete_own" : "chat.moderate_delete", entity: "ChatMessage", entityId: id, metadata: { authorUserId: m.authorId } }, tx);
  });
  await removeStored(m.filePath);
}

/** Where a message's attachment lives, for the download route. Private conversations stay private. */
export async function chatFile(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  await assertActive(actor, client);
  const m = await client.chatMessage.findUnique({ where: { id }, select: { filePath: true, fileName: true, fileMime: true, deletedAt: true, threadUserId: true } });
  if (!m || m.deletedAt || !m.filePath || !m.fileName || !m.fileMime) throw new WorkError("File not found", "NOT_FOUND");
  if (m.threadUserId !== null && m.threadUserId !== actor.id && !can(actor.role, "chat.moderate")) throw new WorkError("File not found", "NOT_FOUND");
  return { path: m.filePath, name: m.fileName, mime: m.fileMime };
}

/** `?with=` from a request: an id-looking string, or null for the team room. */
export function parseThread(v: string | null | undefined): ChatThread {
  return v && /^[a-z0-9]{10,40}$/i.test(v) ? v : null;
}
