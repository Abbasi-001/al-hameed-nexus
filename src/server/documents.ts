import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { readStored, removeStored, saveDocument, StorageError } from "@/lib/storage";

type Actor = { id: string; role: Role };

export const CATEGORIES = ["GENERAL", "CONTRACT", "DRAWING", "INVOICE", "RECEIPT", "PHOTO"] as const;

export class DocumentError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "INTEGRITY" | "INVALID" = "INVALID") {
    super(message);
    this.name = "DocumentError";
  }
}

const optId = z.string().optional().transform((v) => (v ? v : null));
export const documentMetaSchema = z.object({
  title: z.string().trim().max(160).optional().transform((v) => v || null),
  category: z.enum(CATEGORIES).default("GENERAL"),
  projectId: optId,
  clientId: optId,
  entryId: optId,
});

/** Strip path parts and control characters from a client-supplied file name (it is only ever used for display/download). */
export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩"<>|:*?]/g, "_").trim().slice(0, 120);
  return cleaned || "file";
}

export async function uploadDocument(actor: Actor, bytes: Uint8Array, originalName: string, rawMeta: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "documents.manage");
  const meta = documentMetaSchema.parse(rawMeta);
  if (meta.projectId && !(await client.project.findUnique({ where: { id: meta.projectId }, select: { id: true } }))) throw new DocumentError("Project not found", "NOT_FOUND");
  if (meta.clientId && !(await client.client.findUnique({ where: { id: meta.clientId }, select: { id: true } }))) throw new DocumentError("Client not found", "NOT_FOUND");
  if (meta.entryId && !(await client.journalEntry.findUnique({ where: { id: meta.entryId }, select: { id: true } }))) throw new DocumentError("Finance entry not found", "NOT_FOUND");

  const name = cleanName(originalName);
  const saved = await saveDocument(bytes, name); // throws StorageError for disallowed/oversized files
  try {
    const doc = await client.document.create({
      data: {
        title: meta.title ?? name, originalName: name, mime: saved.mime, ext: saved.ext, size: saved.size, sha256: saved.sha256, storagePath: saved.rel,
        category: saved.isImage && meta.category === "GENERAL" ? "PHOTO" : meta.category,
        projectId: meta.projectId, clientId: meta.clientId, entryId: meta.entryId, uploadedById: actor.id,
      },
    });
    await audit({ userId: actor.id, action: "document.uploaded", entity: "Document", entityId: doc.id, metadata: { size: saved.size, mime: saved.mime } }, client);
    return doc;
  } catch (e) {
    await removeStored(saved.rel); // never leave an orphan file behind
    throw e;
  }
}

export interface DocQuery { category?: string; projectId?: string; clientId?: string; entryId?: string; q?: string }

export async function listDocuments(actor: Actor, q: DocQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "documents.manage");
  const where: Prisma.DocumentWhereInput = {
    deletedAt: null,
    ...(q.category && (CATEGORIES as readonly string[]).includes(q.category) ? { category: q.category as "GENERAL" } : {}),
    ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(q.clientId ? { clientId: q.clientId } : {}),
    ...(q.entryId ? { entryId: q.entryId } : {}),
    ...(q.q?.trim() ? { OR: [{ title: { contains: q.q.trim(), mode: "insensitive" } }, { originalName: { contains: q.q.trim(), mode: "insensitive" } }] } : {}),
  };
  return client.document.findMany({
    where, orderBy: { createdAt: "desc" }, take: 200,
    select: { id: true, title: true, originalName: true, mime: true, size: true, category: true, createdAt: true, sharedWithClient: true, project: { select: { code: true, name: true } }, client: { select: { code: true, fullName: true } }, entry: { select: { id: true, txId: true } } },
  });
}

/** Returns the bytes after verifying the stored SHA-256 (detects a file that was altered or corrupted on disk). */
export async function openDocument(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "documents.manage");
  const doc = await client.document.findFirst({ where: { id, deletedAt: null } });
  if (!doc) throw new DocumentError("Document not found", "NOT_FOUND");
  return readVerified(actor, doc, client);
}

/** The client record behind a portal login (null when the login is not linked or the client is inactive). */
export async function clientFor(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "portal.view.own");
  if (actor.role !== "CLIENT") return null;
  const c = await client.client.findUnique({ where: { userId: actor.id } });
  return c && c.status !== "INACTIVE" ? c : null;
}

/** A client can open ONLY documents that an administrator shared and that belong to that client or to one of that client's projects. */
export async function openSharedDocument(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  const c = await clientFor(actor, client);
  if (!c) throw new DocumentError("Document not found", "NOT_FOUND");
  const doc = await client.document.findFirst({
    where: { id, deletedAt: null, sharedWithClient: true, OR: [{ clientId: c.id }, { project: { clientId: c.id } }] },
  });
  if (!doc) throw new DocumentError("Document not found", "NOT_FOUND"); // same answer whether it exists or not
  return readVerified(actor, doc, client);
}

/** Administrators decide what a client may see. Off by default. */
export async function setDocumentShared(actor: Actor, id: string, shared: boolean, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "documents.manage");
  const doc = await client.document.findFirst({ where: { id, deletedAt: null }, select: { clientId: true, projectId: true } });
  if (!doc) throw new DocumentError("Document not found", "NOT_FOUND");
  if (shared) {
    const owner = doc.clientId ? true : doc.projectId ? Boolean((await client.project.findUnique({ where: { id: doc.projectId }, select: { clientId: true } }))?.clientId) : false;
    if (!owner) throw new DocumentError("Link the document to a client, or to a project that has a client, before sharing it");
  }
  await client.document.update({ where: { id }, data: { sharedWithClient: shared } });
  await audit({ userId: actor.id, action: shared ? "document.shared_with_client" : "document.unshared", entity: "Document", entityId: id }, client);
}

async function readVerified(actor: Actor, doc: { id: string; storagePath: string; sha256: string; mime: string; originalName: string }, client: PrismaClient) {
  const id = doc.id;
  let bytes: Buffer;
  try {
    bytes = await readStored(doc.storagePath);
  } catch (e) {
    if (e instanceof StorageError) throw e;
    throw new DocumentError("The stored file is missing. Restore it from backup.", "INTEGRITY");
  }
  if (createHash("sha256").update(bytes).digest("hex") !== doc.sha256) {
    await audit({ userId: actor.id, action: "document.integrity_failed", entity: "Document", entityId: id, result: "FAILED" }, client);
    throw new DocumentError("Integrity check failed: the file no longer matches its recorded fingerprint.", "INTEGRITY");
  }
  await audit({ userId: actor.id, action: "document.downloaded", entity: "Document", entityId: id }, client);
  return { doc, bytes };
}

/** Soft delete: hidden from lists and downloads; the file and its record are kept for audit/retention. */
export async function deleteDocument(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "documents.manage");
  const r = await client.document.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
  if (r.count !== 1) throw new DocumentError("Document not found", "NOT_FOUND");
  await audit({ userId: actor.id, action: "document.deleted", entity: "Document", entityId: id }, client);
}
