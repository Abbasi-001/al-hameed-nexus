import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { nextCode } from "@/server/codes";

type Actor = { id: string; role: Role };
type Tx = Prisma.TransactionClient;

export class SalesError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "STATE" | "INVALID") {
    super(message);
    this.name = "SalesError";
  }
}

const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const money = z.string().trim().regex(/^\d{1,13}(\.\d{1,2})?$/, "Amount like 1500000 or 1500000.50 (at most 13 digits before the point)").optional().or(z.literal("")).transform((v) => (v ? v : null));
const date = z.string().optional().transform((v) => (v ? new Date(v) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), "Invalid date");

/** WON is only reachable through conversion/acceptance, never by hand. */
export const MANUAL_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "LOST"] as const;

export const leadSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    company: opt(),
    phone: opt(30),
    email: z.string().trim().email().optional().or(z.literal("")).transform((v) => (v ? v.toLowerCase() : null)),
    city: opt(80),
    source: opt(80),
    interest: opt(300),
    estimatedValue: money,
    status: z.enum(MANUAL_STATUSES).default("NEW"),
    lostReason: opt(300),
    nextFollowUp: date,
    notes: opt(2000),
  })
  .refine((v) => v.status !== "LOST" || !!v.lostReason, { message: "Say why the lead was lost", path: ["lostReason"] });

export interface LeadQuery { q?: string; status?: string; page?: number; pageSize?: number }
const STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"];

function where(q: LeadQuery): Prisma.LeadWhereInput {
  const w: Prisma.LeadWhereInput = {};
  if (q.status && STATUSES.includes(q.status)) w.status = q.status as Prisma.LeadWhereInput["status"];
  const term = q.q?.trim();
  if (term) w.OR = ["name", "company", "phone", "email", "city", "code", "source"].map((f) => ({ [f]: { contains: term, mode: "insensitive" } }));
  return w;
}

export async function listLeads(actor: Actor, q: LeadQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.view");
  const pageSize = Math.min(Math.max(q.pageSize ?? 20, 1), 100);
  const page = Math.max(q.page ?? 1, 1);
  const [total, items] = await Promise.all([
    client.lead.count({ where: where(q) }),
    client.lead.findMany({ where: where(q), orderBy: [{ nextFollowUp: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { total, page, pageSize, pages: Math.max(Math.ceil(total / pageSize), 1), items };
}

export async function getLead(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.view");
  return client.lead.findUnique({
    where: { id },
    include: { log: { orderBy: { createdAt: "desc" }, take: 100 }, quotations: { orderBy: { createdAt: "desc" } }, convertedClient: { select: { id: true, code: true, fullName: true } } },
  });
}

export async function createLead(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  const data = leadSchema.parse(raw);
  return client.$transaction(async (tx) => {
    const l = await tx.lead.create({ data: { ...data, code: await nextCode(tx, "LD"), createdById: actor.id } });
    await audit({ userId: actor.id, action: "lead.created", entity: "Lead", entityId: l.id }, tx);
    return l;
  });
}

export async function updateLead(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  const data = leadSchema.parse(raw);
  return client.$transaction(async (tx) => {
    const cur = await tx.lead.findUnique({ where: { id } });
    if (!cur) throw new SalesError("Lead not found", "NOT_FOUND");
    if (cur.status === "WON") throw new SalesError("A converted lead is closed; manage the client instead", "STATE");
    if (data.status === "LOST" && (await tx.quotation.count({ where: { leadId: id, status: { in: ["SENT", "ACCEPTED"] } } })) > 0) {
      throw new SalesError("This lead has a sent or accepted quotation; decide it before marking the lead lost", "STATE");
    }
    // Compare-and-set: a conversion that committed meanwhile is never overwritten.
    const done = await tx.lead.updateMany({ where: { id, convertedClientId: null, status: { not: "WON" } }, data });
    if (done.count !== 1) throw new SalesError("This lead was converted meanwhile and is now closed", "STATE");
    const l = await tx.lead.findUniqueOrThrow({ where: { id } });
    await audit({ userId: actor.id, action: "lead.updated", entity: "Lead", entityId: id, metadata: { from: cur.status, to: l.status } }, tx);
    return l;
  });
}

export async function addLeadNote(actor: Actor, leadId: string, text: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  const t = z.string().trim().min(1).max(2000).parse(text);
  return client.$transaction(async (tx) => {
    if (!(await tx.lead.findUnique({ where: { id: leadId }, select: { id: true } }))) throw new SalesError("Lead not found", "NOT_FOUND");
    const n = await tx.leadNote.create({ data: { leadId, text: t, createdById: actor.id } });
    await audit({ userId: actor.id, action: "lead.note_added", entity: "Lead", entityId: leadId }, tx);
    return n;
  });
}

/** Turns a lead into a client exactly once (unique convertedClientId + compare-and-set on status). */
export async function convertLeadInTx(tx: Tx, actorId: string, leadId: string) {
  const lead = await tx.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw new SalesError("Lead not found", "NOT_FOUND");
  if (lead.convertedClientId) return tx.client.findUniqueOrThrow({ where: { id: lead.convertedClientId } });
  if (lead.status === "LOST") throw new SalesError("A lost lead cannot be converted; reopen it first", "STATE");
  const c = await tx.client.create({
    data: { code: await nextCode(tx, "CL"), fullName: lead.name, company: lead.company, phone: lead.phone, email: lead.email, city: lead.city, notes: lead.notes, status: "ACTIVE" },
  });
  const done = await tx.lead.updateMany({ where: { id: leadId, convertedClientId: null }, data: { convertedClientId: c.id, status: "WON", nextFollowUp: null } });
  if (done.count !== 1) throw new SalesError("This lead was converted by someone else", "STATE");
  await audit({ userId: actorId, action: "lead.converted", entity: "Lead", entityId: leadId, metadata: { clientId: c.id } }, tx);
  return c;
}

export async function convertLead(actor: Actor, leadId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  assertCan(actor.role, "crm.manage");
  return client.$transaction((tx) => convertLeadInTx(tx, actor.id, leadId));
}