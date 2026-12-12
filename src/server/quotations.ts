import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toDecimalString } from "@/lib/money";
import { computeTotals, parseQuantity, parseTaxBps } from "@/lib/quote-math";
import { nextCode } from "@/server/codes";
import { convertLeadInTx, SalesError } from "@/server/leads";

type Actor = { id: string; role: Role };
const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const moneyStr = z.string().trim().regex(/^\d{1,13}(\.\d{1,2})?$/, "Amount like 1500000 or 1500000.50 (at most 13 digits before the point)");
const endOfDay = (v: string) => new Date(`${v}T23:59:59.999+05:00`);

const itemSchema = z.object({
  description: z.string().trim().min(1, "Every line needs a description").max(300),
  unit: opt(20),
  quantity: z.string().trim(),
  unitPrice: moneyStr,
});

export const quotationSchema = z
  .object({
    title: z.string().trim().min(2).max(150),
    clientId: z.string().optional().transform((v) => (v ? v : null)),
    leadId: z.string().optional().transform((v) => (v ? v : null)),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date").optional().or(z.literal("")).transform((v) => (v ? v : null)),
    discount: moneyStr.optional().or(z.literal("")).transform((v) => v || "0"),
    taxPercent: z.string().trim().optional().transform((v) => v ?? "0"),
    terms: opt(3000),
    notes: opt(2000),
    items: z.array(itemSchema).min(1, "Add at least one line").max(200),
  })
  .refine((v) => !!v.clientId !== !!v.leadId, { message: "Choose either a client or a lead", path: ["clientId"] });

/** Validates and prices a quotation; throws SalesError(INVALID) with a readable message. */
function price(input: z.infer<typeof quotationSchema>) {
  try {
    const items = input.items.map((i) => ({ ...i, qtyMilli: parseQuantity(i.quantity) }));
    const taxBps = parseTaxBps(input.taxPercent);
    return { items, taxBps, totals: computeTotals(items, input.discount, taxBps) };
  } catch (e) {
    throw new SalesError(e instanceof Error ? e.message : "Invalid quotation", "INVALID");
  }
}

/** Validates the customer; a lead that was already converted is replaced by its client. */
async function assertParty(tx: Prisma.TransactionClient, clientId: string | null, leadId: string | null): Promise<{ clientId: string | null; leadId: string | null }> {
  if (clientId && !(await tx.client.findUnique({ where: { id: clientId }, select: { id: true } }))) throw new SalesError("Client not found", "NOT_FOUND");
  if (leadId) {
    const l = await tx.lead.findUnique({ where: { id: leadId }, select: { status: true, convertedClientId: true } });
    if (!l) throw new SalesError("Lead not found", "NOT_FOUND");
    if (l.convertedClientId) return { clientId: l.convertedClientId, leadId: null };
    if (l.status === "LOST") throw new SalesError("This lead is marked lost", "STATE");
  }
  return { clientId, leadId };
}

function rows(p: ReturnType<typeof price>) {
  return p.items.map((i, idx) => ({ position: idx, description: i.description, unit: i.unit, qtyMilli: i.qtyMilli, unitPrice: i.unitPrice, lineTotal: toDecimalString(p.totals.lines[idx] ?? 0n) }));
}

function header(input: z.infer<typeof quotationSchema>, p: ReturnType<typeof price>) {
  return {
    title: input.title, clientId: input.clientId, leadId: input.leadId, validUntil: input.validUntil ? endOfDay(input.validUntil) : null,
    subtotal: toDecimalString(p.totals.subtotal), discount: toDecimalString(p.totals.discount), taxBps: p.taxBps,
    taxAmount: toDecimalString(p.totals.taxAmount), total: toDecimalString(p.totals.total), terms: input.terms, notes: input.notes,
  };
}

export async function createQuotation(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  const input = quotationSchema.parse(raw);
  const p = price(input);
  return client.$transaction(async (tx) => {
    const party = await assertParty(tx, input.clientId, input.leadId);
    const q = await tx.quotation.create({ data: { ...header({ ...input, ...party }, p), code: await nextCode(tx, "QT"), createdById: actor.id, items: { create: rows(p) } } });
    await audit({ userId: actor.id, action: "quotation.created", entity: "Quotation", entityId: q.id, metadata: { total: toDecimalString(p.totals.total) } }, tx);
    return q;
  });
}

export async function updateQuotation(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  const input = quotationSchema.parse(raw);
  const p = price(input);
  return client.$transaction(async (tx) => {
    // Row lock via compare-and-set: a concurrent save/send waits here, so item rows and header totals always come from ONE save.
    const locked = await tx.quotation.updateMany({ where: { id, status: "DRAFT" }, data: { updatedAt: new Date() } });
    if (locked.count !== 1) {
      if (!(await tx.quotation.findUnique({ where: { id }, select: { id: true } }))) throw new SalesError("Quotation not found", "NOT_FOUND");
      throw new SalesError("Only a draft can be edited", "STATE");
    }
    const party = await assertParty(tx, input.clientId, input.leadId);
    await tx.quotationItem.deleteMany({ where: { quotationId: id } });
    const q = await tx.quotation.update({ where: { id }, data: { ...header({ ...input, ...party }, p), items: { create: rows(p) } } });
    await audit({ userId: actor.id, action: "quotation.updated", entity: "Quotation", entityId: id, metadata: { total: toDecimalString(p.totals.total) } }, tx);
    return q;
  });
}

/** Compare-and-set status change so two admins cannot both win a race. */
async function transition(tx: Prisma.TransactionClient, id: string, from: "DRAFT" | "SENT", to: "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED") {
  const res = await tx.quotation.updateMany({
    where: { id, status: from },
    data: { status: to, ...(to === "SENT" ? { sentAt: new Date() } : { decidedAt: new Date() }) },
  });
  if (res.count !== 1) throw new SalesError(from === "DRAFT" ? "Only a draft can be sent" : "Only a sent quotation can be accepted, rejected or expired", "STATE");
}

export async function sendQuotation(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  return client.$transaction(async (tx) => {
    // Lock the draft first so a concurrent edit cannot change what we are about to validate and freeze.
    const locked = await tx.quotation.updateMany({ where: { id, status: "DRAFT" }, data: { updatedAt: new Date() } });
    if (locked.count !== 1) throw new SalesError("Only a draft can be sent", "STATE");
    const q = await tx.quotation.findUnique({ where: { id }, select: { validUntil: true, leadId: true, _count: { select: { items: true } } } });
    if (!q) throw new SalesError("Quotation not found", "NOT_FOUND");
    if (q._count.items === 0) throw new SalesError("Add at least one line before sending", "STATE");
    if (q.validUntil && q.validUntil < new Date()) throw new SalesError("The validity date has already passed; edit it first", "STATE");
    await transition(tx, id, "DRAFT", "SENT");
    if (q.leadId) await tx.lead.updateMany({ where: { id: q.leadId, status: { in: ["NEW", "CONTACTED", "QUALIFIED"] } }, data: { status: "QUOTED" } });
    await audit({ userId: actor.id, action: "quotation.sent", entity: "Quotation", entityId: id }, tx);
  });
}

export async function decideQuotation(actor: Actor, id: string, decision: "ACCEPTED" | "REJECTED" | "EXPIRED", client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  return client.$transaction(async (tx) => {
    const q = await tx.quotation.findUnique({ where: { id }, select: { validUntil: true, leadId: true } });
    if (!q) throw new SalesError("Quotation not found", "NOT_FOUND");
    if (decision === "ACCEPTED" && q.validUntil && q.validUntil < new Date()) throw new SalesError("This quotation has expired; issue a new one", "STATE");
    await transition(tx, id, "SENT", decision);
    await audit({ userId: actor.id, action: `quotation.${decision.toLowerCase()}`, entity: "Quotation", entityId: id }, tx);
  });
}

/** Accepted quotation -> project (contract value = quoted total). A lead-based quotation converts the lead to a client first. Once only. */
export async function createProjectFromQuotation(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  assertCan(actor.role, "projects.manage");
  return client.$transaction(async (tx) => {
    const q = await tx.quotation.findUnique({ where: { id } });
    if (!q) throw new SalesError("Quotation not found", "NOT_FOUND");
    if (q.status !== "ACCEPTED") throw new SalesError("Only an accepted quotation can become a project", "STATE");
    if (q.projectId) throw new SalesError("A project was already created from this quotation", "STATE");
    let clientId = q.clientId;
    if (!clientId && q.leadId) {
      assertCan(actor.role, "crm.manage");
      clientId = (await convertLeadInTx(tx, actor.id, q.leadId)).id;
    }
    const code = await nextCode(tx, "PR");
    const project = await tx.project.create({ data: { code, name: q.title, clientId, contractValue: q.total, status: "PLANNING" } });
    const linked = await tx.quotation.updateMany({ where: { id, projectId: null, status: "ACCEPTED" }, data: { projectId: project.id, clientId } });
    if (linked.count !== 1) throw new SalesError("A project was already created from this quotation", "STATE");
    await tx.progressHistory.create({ data: { projectId: project.id, pct: 0, reason: "Opening progress entered by administrator", userId: actor.id } });
    await audit({ userId: actor.id, action: "quotation.project_created", entity: "Quotation", entityId: id, metadata: { projectId: project.id } }, tx);
    return project;
  });
}

export interface QuotationQuery { q?: string; status?: string; page?: number; pageSize?: number }
const STATUSES = ["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"];

export async function listQuotations(actor: Actor, q: QuotationQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.view");
  const pageSize = Math.min(Math.max(q.pageSize ?? 20, 1), 100);
  const page = Math.max(q.page ?? 1, 1);
  const w: Prisma.QuotationWhereInput = {};
  if (q.status && STATUSES.includes(q.status)) w.status = q.status as Prisma.QuotationWhereInput["status"];
  const term = q.q?.trim();
  if (term) w.OR = [{ code: { contains: term, mode: "insensitive" } }, { title: { contains: term, mode: "insensitive" } }, { client: { fullName: { contains: term, mode: "insensitive" } } }, { lead: { name: { contains: term, mode: "insensitive" } } }];
  const [total, items] = await Promise.all([
    client.quotation.count({ where: w }),
    client.quotation.findMany({ where: w, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: { client: { select: { fullName: true } }, lead: { select: { name: true } } } }),
  ]);
  return { total, page, pageSize, pages: Math.max(Math.ceil(total / pageSize), 1), items };
}

export async function getQuotation(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.view");
  return client.quotation.findUnique({
    where: { id },
    include: { items: { orderBy: { position: "asc" } }, client: true, lead: true, project: { select: { id: true, code: true } } },
  });
}
/** Choices for the "For" selector: every client, plus open leads (not lost, not yet converted). */
export async function quotationParties(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.view");
  const [clients, leads] = await Promise.all([
    client.client.findMany({ orderBy: { fullName: "asc" }, take: 1000, select: { id: true, code: true, fullName: true } }),
    client.lead.findMany({ where: { status: { in: ["NEW", "CONTACTED", "QUALIFIED", "QUOTED"] }, convertedClientId: null }, orderBy: { name: "asc" }, take: 1000, select: { id: true, code: true, name: true } }),
  ]);
  return [
    ...clients.map((c) => ({ value: `client:${c.id}`, label: `Client · ${c.code} · ${c.fullName}` })),
    ...leads.map((l) => ({ value: `lead:${l.id}`, label: `Lead · ${l.code} · ${l.name}` })),
  ];
}
