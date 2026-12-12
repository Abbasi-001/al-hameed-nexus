import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { clientFor } from "@/server/documents";

type Actor = { id: string; role: Role };

/**
 * What a client may see: ONLY their own projects, in a deliberately small shape.
 * Never included: contract value, budget, expenses, profit, finance entries, employees, internal notes.
 */
export async function clientPortalView(actor: Actor, client: PrismaClient = defaultDb) {
  const c = await clientFor(actor, client);
  if (!c) return null;
  const projects = await client.project.findMany({
    where: { clientId: c.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, code: true, name: true, status: true, siteLocation: true, startDate: true, expectedEnd: true, progressPct: true,
      milestones: { orderBy: { createdAt: "asc" }, select: { id: true, title: true, status: true, approvedAt: true } },
      documents: { where: { deletedAt: null, sharedWithClient: true }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, category: true, createdAt: true } },
    },
  });
  const general = await client.document.findMany({
    where: { clientId: c.id, projectId: null, deletedAt: null, sharedWithClient: true },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, category: true, createdAt: true },
  });
  return { client: { code: c.code, fullName: c.fullName }, projects, documents: general };
}
