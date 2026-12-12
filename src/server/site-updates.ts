import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { notifyAdmins } from "@/server/notifications";
import { employeeFor, WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

export const SITE_KINDS = ["PROGRESS", "ISSUE", "DELIVERY", "SAFETY"] as const;
const MAX_POSTS_PER_DAY = 50;

export const siteUpdateSchema = z.object({
  projectId: z.string().min(1),
  kind: z.enum(SITE_KINDS).default("PROGRESS"),
  body: z.string().trim().min(3, "Write at least a few words").max(2000),
  requestId: z.string().min(8).max(64).optional().transform((v) => v || null),
});

/** Post a site update. Administrators may post to any open project; employees only to projects they are currently assigned to. */
export async function postSiteUpdate(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "site.post.own");
  const d = siteUpdateSchema.parse(raw);
  if (actor.role === "EMPLOYEE") {
    const emp = await employeeFor(actor, client);
    const ok = emp && (await client.projectAssignment.findFirst({ where: { employeeId: emp.id, projectId: d.projectId, endedAt: null }, select: { id: true } }));
    if (!ok) throw new WorkError("Project not found", "NOT_FOUND"); // same answer for unassigned and non-existent
  }
  const project = await client.project.findUnique({ where: { id: d.projectId }, select: { code: true, name: true, status: true } });
  if (!project) throw new WorkError("Project not found", "NOT_FOUND");
  if (project.status === "COMPLETED" || project.status === "CANCELLED") throw new WorkError("This project is closed; site updates are no longer accepted");
  if (d.requestId) {
    const prior = await client.siteUpdate.findUnique({ where: { requestId: d.requestId } });
    if (prior) return sameRequest(prior, d, actor.id);
  }
  const since = new Date(Date.now() - 24 * 3600_000);
  try {
    // Count, create and audit as one unit under a per-author lock: parallel posts cannot slip past the daily cap, and a post never exists without its audit record.
    const u = await client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`site-post:${actor.id}`}))`;
      if ((await tx.siteUpdate.count({ where: { authorId: actor.id, createdAt: { gte: since } } })) >= MAX_POSTS_PER_DAY) throw new WorkError("Daily limit of site updates reached; try again tomorrow");
      const created = await tx.siteUpdate.create({ data: { projectId: d.projectId, authorId: actor.id, kind: d.kind, body: d.body, requestId: d.requestId } });
      await audit({ userId: actor.id, action: "site.post", entity: "SiteUpdate", entityId: created.id, metadata: { projectId: d.projectId, kind: d.kind } }, tx);
      return created;
    });
    if (actor.role === "EMPLOYEE") {
      await notifyAdmins({ kind: d.kind === "ISSUE" || d.kind === "SAFETY" ? "site.alert" : "site.update", title: `${d.kind === "PROGRESS" ? "Site update" : `Site ${d.kind.toLowerCase()}`} — ${project.code}`, body: d.body.slice(0, 200), link: "/dashboard/activity" }, client);
    }
    return u;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002" && d.requestId) {
      const prior = await client.siteUpdate.findUnique({ where: { requestId: d.requestId } });
      if (prior) return sameRequest(prior, d, actor.id);
    }
    throw e;
  }
}

function sameRequest<T extends { projectId: string; authorId: string; kind: string; body: string }>(stored: T, d: z.infer<typeof siteUpdateSchema>, userId: string): T {
  if (stored.projectId !== d.projectId || stored.authorId !== userId || stored.kind !== d.kind || stored.body !== d.body) {
    throw new WorkError("This request id was already used for a different update. Reload the page and try again.");
  }
  return stored;
}

export interface FeedQuery { projectId?: string; kind?: string; limit?: number }

/** The whole feed, for administrators. */
export async function listFeed(actor: Actor, q: FeedQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "site.view");
  const kind = (SITE_KINDS as readonly string[]).includes(q.kind ?? "") ? (q.kind as (typeof SITE_KINDS)[number]) : undefined;
  return client.siteUpdate.findMany({
    where: { ...(q.projectId ? { projectId: q.projectId } : {}), ...(kind ? { kind } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(q.limit ?? 100, 1), 200),
    select: { id: true, kind: true, body: true, createdAt: true, project: { select: { id: true, code: true, name: true } }, author: { select: { name: true, role: true } } },
  });
}

/** An employee sees only their own posts. */
export async function myUpdates(actor: Actor, limit = 10, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "site.post.own");
  return client.siteUpdate.findMany({
    where: { authorId: actor.id },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 50),
    select: { id: true, kind: true, body: true, createdAt: true, project: { select: { code: true, name: true } } },
  });
}

/** Projects the actor may post to (administrators: every open project; employees: current assignments). */
export async function postableProjects(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "site.post.own");
  const open = { status: { notIn: ["COMPLETED", "CANCELLED"] as ("COMPLETED" | "CANCELLED")[] } };
  if (actor.role === "SUPER_ADMIN") return client.project.findMany({ where: open, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
  const emp = await employeeFor(actor, client);
  if (!emp) return [];
  const rows = await client.projectAssignment.findMany({ where: { employeeId: emp.id, endedAt: null, project: open }, select: { project: { select: { id: true, code: true, name: true } } } });
  return rows.map((r) => r.project);
}