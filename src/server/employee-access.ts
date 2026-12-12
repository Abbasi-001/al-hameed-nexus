import { createHash } from "node:crypto";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan, ForbiddenError, GRANTABLE_TO_EMPLOYEE, type Permission } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { readStored, removeStored, saveDocument, StorageError } from "@/lib/storage";
import { cleanName } from "@/server/documents";
import { employeeFor, WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };
const GRANTABLE_KEYS: readonly string[] = GRANTABLE_TO_EMPLOYEE.map((g) => g.key);

/** Live check (never cached) so revoking a grant takes effect on the very next request. */
export async function hasGrant(actor: Actor, permission: Permission, client: PrismaClient = defaultDb): Promise<boolean> {
  if (actor.role === "SUPER_ADMIN") return true;
  if (actor.role !== "EMPLOYEE" || !GRANTABLE_KEYS.includes(permission)) return false;
  return Boolean(await client.userPermission.findUnique({ where: { userId_permission: { userId: actor.id, permission } }, select: { id: true } }));
}

export async function employeeGrants(actor: Actor, employeeId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  const emp = await client.employee.findUnique({ where: { id: employeeId }, select: { userId: true } });
  if (!emp) throw new WorkError("Employee not found", "NOT_FOUND");
  if (!emp.userId) return [] as string[];
  return (await client.userPermission.findMany({ where: { userId: emp.userId }, select: { permission: true } })).map((g) => g.permission);
}

/** Replace an employee's extra permissions. Only whitelisted keys; only employees that have a login. Audited with before/after. */
export async function setEmployeeGrants(actor: Actor, employeeId: string, requested: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "employees.manage");
  if (!Array.isArray(requested) || requested.some((p) => typeof p !== "string")) throw new WorkError("Invalid permission list");
  const wanted = [...new Set(requested as string[])];
  const bad = wanted.filter((p) => !GRANTABLE_KEYS.includes(p));
  if (bad.length) throw new ForbiddenError(`Not grantable: ${bad.join(", ")}`);
  const emp = await client.employee.findUnique({ where: { id: employeeId }, include: { user: { select: { id: true, role: true } } } });
  if (!emp) throw new WorkError("Employee not found", "NOT_FOUND");
  if (!emp.user || emp.user.role !== "EMPLOYEE") throw new WorkError("This employee has no login yet");
  const userId = emp.user.id;
  const before = (await client.userPermission.findMany({ where: { userId }, select: { permission: true } })).map((g) => g.permission);
  await client.$transaction([
    client.userPermission.deleteMany({ where: { userId, permission: { notIn: wanted } } }),
    ...wanted.map((permission) => client.userPermission.upsert({ where: { userId_permission: { userId, permission } }, create: { userId, permission, grantedById: actor.id }, update: {} })),
  ]);
  await audit({ userId: actor.id, action: "employee.permissions_changed", entity: "Employee", entityId: employeeId, metadata: { before, after: wanted } }, client);
}

/** Projects the employee is CURRENTLY assigned to. No contract value, budget, client or finance data is selected. */
export async function myProjects(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "portal.view.own");
  const emp = await employeeFor(actor, client);
  if (!emp) return [];
  const rows = await client.projectAssignment.findMany({
    where: { employeeId: emp.id, endedAt: null },
    orderBy: { assignedAt: "desc" },
    select: {
      role: true,
      project: {
        select: {
          id: true, code: true, name: true, status: true, siteLocation: true, startDate: true, expectedEnd: true, progressPct: true,
          milestones: { orderBy: { createdAt: "asc" }, select: { id: true, title: true, status: true } },
          documents: { where: { deletedAt: null, uploadedById: actor.id, taskId: null }, orderBy: { createdAt: "desc" }, select: { id: true, originalName: true, size: true, createdAt: true } },
        },
      },
    },
  });
  return rows.map((r) => ({ myRole: r.role, ...r.project }));
}

async function assignedProject(actor: Actor, projectId: string, client: PrismaClient) {
  const emp = await employeeFor(actor, client);
  const ok = emp && (await client.projectAssignment.findFirst({ where: { employeeId: emp.id, projectId, endedAt: null }, select: { id: true } }));
  if (!ok) throw new WorkError("Project not found", "NOT_FOUND"); // same answer for unassigned and non-existent
}

/** Needs the explicit grant AND an active assignment to that project. */
export async function uploadProjectFile(actor: Actor, projectId: string, bytes: Uint8Array, originalName: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "portal.view.own");
  await assignedProject(actor, projectId, client);
  if (!(await hasGrant(actor, "documents.upload.project", client))) throw new ForbiddenError("Missing permission: documents.upload.project");
  const name = cleanName(originalName);
  const saved = await saveDocument(bytes, name);
  try {
    const doc = await client.document.create({
      data: { title: name, originalName: name, mime: saved.mime, ext: saved.ext, size: saved.size, sha256: saved.sha256, storagePath: saved.rel, category: saved.isImage ? "PHOTO" : "GENERAL", projectId, uploadedById: actor.id },
    });
    await audit({ userId: actor.id, action: "document.uploaded", entity: "Document", entityId: doc.id, metadata: { projectId, size: saved.size, byEmployee: true } }, client);
    return doc;
  } catch (e) {
    await removeStored(saved.rel);
    throw e;
  }
}

/** An employee may open only files THEY uploaded, on projects they are still assigned to. */
export async function openOwnProjectFile(actor: Actor, projectId: string, docId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "portal.view.own");
  await assignedProject(actor, projectId, client);
  const doc = await client.document.findFirst({ where: { id: docId, projectId, uploadedById: actor.id, deletedAt: null } });
  if (!doc) throw new WorkError("File not found", "NOT_FOUND");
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
