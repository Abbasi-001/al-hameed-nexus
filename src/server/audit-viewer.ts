import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";

const PAGE = 50;
const filterSchema = z.object({
  action: z.string().trim().max(80).optional(),
  userId: z.string().trim().max(40).optional(),
  result: z.enum(["OK", "FAILED", "DENIED"]).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  before: z.string().regex(/^\d{1,18}$/).optional(), // keyset cursor: events older than this id
});
/** Raw (untrusted) query-string values; validated by `filterSchema`. */
export type AuditFilter = Record<string, string | undefined>;

/** Read-only audit log for Super Administrators (metadata was already scrubbed of secrets when written). */
export async function listAuditEvents(actor: { role: Role }, raw: AuditFilter, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "audit.view");
  const f = filterSchema.parse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== "" && v != null)));
  const at: { gte?: Date; lt?: Date } = {};
  if (f.from) at.gte = new Date(`${f.from}T00:00:00.000Z`);
  if (f.to) at.lt = new Date(new Date(`${f.to}T00:00:00.000Z`).getTime() + 86_400_000);
  const rows = await client.auditEvent.findMany({
    where: {
      ...(f.action ? { action: { contains: f.action, mode: "insensitive" } } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.result ? { result: f.result } : {}),
      ...(at.gte || at.lt ? { at } : {}),
      ...(f.before ? { id: { lt: BigInt(f.before) } } : {}),
    },
    orderBy: { id: "desc" },
    take: PAGE + 1,
  });
  const page = rows.slice(0, PAGE).map((r) => ({ id: r.id.toString(), at: r.at, userId: r.userId, action: r.action, entity: r.entity, entityId: r.entityId, result: r.result, ip: r.ip, metadata: r.metadata }));
  return { events: page, nextBefore: rows.length > PAGE ? page[page.length - 1]?.id ?? null : null };
}
