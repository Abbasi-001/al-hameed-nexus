import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { nextCode } from "@/server/codes";

type Actor = { id: string; role: Role };
const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const clientSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  company: opt(),
  phone: opt(30),
  email: z.string().trim().email().optional().or(z.literal("")).transform((v) => (v ? v.toLowerCase() : null)),
  address: opt(300),
  city: opt(80),
  country: opt(80),
  notes: opt(2000),
  status: z.enum(["ACTIVE", "INACTIVE", "PROSPECT"]).default("ACTIVE"),
});

const SORTS = { code: "code", fullName: "fullName", city: "city", createdAt: "createdAt" } as const;
export type ClientSort = keyof typeof SORTS;

export interface ClientQuery { q?: string; status?: string; sort?: string; dir?: string; page?: number; pageSize?: number }

function where(q: ClientQuery): Prisma.ClientWhereInput {
  const w: Prisma.ClientWhereInput = {};
  if (q.status && ["ACTIVE", "INACTIVE", "PROSPECT"].includes(q.status)) w.status = q.status;
  const term = q.q?.trim();
  if (term) {
    w.OR = ["fullName", "company", "phone", "email", "city", "code"].map((f) => ({ [f]: { contains: term, mode: "insensitive" } }));
  }
  return w;
}

/** Server-side search + filter + sort + pagination (whitelisted sort keys, bounded page size). */
export async function listClients(actor: Actor, q: ClientQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.view");
  const pageSize = Math.min(Math.max(q.pageSize ?? 20, 1), 100);
  const page = Math.max(q.page ?? 1, 1);
  const sortKey = SORTS[(q.sort as ClientSort) ?? "createdAt"] ?? "createdAt";
  const dir = q.dir === "asc" ? "asc" : "desc";
  const [total, items] = await Promise.all([
    client.client.count({ where: where(q) }),
    client.client.findMany({
      where: where(q),
      orderBy: { [sortKey]: dir },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { projects: { select: { contractValue: true } } },
    }),
  ]);
  return {
    total, page, pageSize, pages: Math.max(Math.ceil(total / pageSize), 1),
    items: items.map(({ projects, ...c }) => ({ ...c, projectCount: projects.length, contractValue: projects.reduce((s, p) => s + Number(p.contractValue), 0) })),
  };
}

export async function createClient(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.manage");
  const data = clientSchema.parse(raw);
  return client.$transaction(async (tx) => {
    const c = await tx.client.create({ data: { ...data, code: await nextCode(tx, "CL") } });
    await audit({ userId: actor.id, action: "client.created", entity: "Client", entityId: c.id }, tx);
    return c;
  });
}

export async function updateClient(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.manage");
  const c = await client.client.update({ where: { id }, data: clientSchema.parse(raw) });
  await audit({ userId: actor.id, action: "client.updated", entity: "Client", entityId: id }, client);
  return c;
}

export async function getClient(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.view");
  return client.client.findUnique({
    where: { id },
    include: { projects: { orderBy: { createdAt: "desc" } }, noteLog: { orderBy: { createdAt: "desc" }, take: 100 } },
  });
}

/** Communication history entry. */
export async function addClientNote(actor: Actor, clientId: string, text: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.manage");
  const t = z.string().trim().min(1).max(2000).parse(text);
  const n = await client.clientNote.create({ data: { clientId, text: t, createdById: actor.id } });
  await audit({ userId: actor.id, action: "client.note_added", entity: "Client", entityId: clientId }, client);
  return n;
}

export async function exportClientsCsv(actor: Actor, q: ClientQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "crm.manage");
  const rows = await client.client.findMany({ where: where(q), orderBy: { code: "asc" }, take: 10_000 });
  await audit({ userId: actor.id, action: "client.export", entity: "Client", metadata: { count: rows.length } }, client);
  return toCsv(
    ["Client ID", "Name", "Company", "Phone", "Email", "City", "Country", "Status", "Address"],
    rows.map((c) => [c.code, c.fullName, c.company, c.phone, c.email, c.city, c.country, c.status, c.address]),
  );
}
