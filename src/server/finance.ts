import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { sumMinor, toMinor } from "@/lib/money";
import { createEntryAs, LedgerError, type EntryInput } from "@/server/ledger";

type Actor = { id: string; role: Role };

export const INCOME_TYPES = {
  CLIENT_PAYMENT: { label: "Client payment", account: "4000" },
  ADVANCE: { label: "Advance payment", account: "4000" },
  INSTALLMENT: { label: "Installment", account: "4000" },
  OTHER_INCOME: { label: "Other income", account: "4100" },
} as const;

export const EXPENSE_TYPES = {
  MATERIAL: { label: "Material purchase", account: "5000" },
  LABOUR: { label: "Labour", account: "5100" },
  SALARY: { label: "Salaries", account: "5200" },
  TRANSPORT: { label: "Transportation", account: "5300" },
  EQUIPMENT: { label: "Equipment", account: "5400" },
  SITE: { label: "Site expenses", account: "5500" },
  ADMIN: { label: "Administrative", account: "5600" },
  SUPPLIER_PAYMENT: { label: "Supplier payment (settles a payable)", account: "2000" },
} as const;

/** Where the money physically is. */
export const METHODS = { CASH: { label: "Cash", account: "1000" }, BANK: { label: "Bank", account: "1010" } } as const;

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 25000 or 25000.50")
  .refine((v) => toMinor(v) > 0n, "Amount must be greater than zero");

const common = {
  idempotencyKey: z.string().min(8).max(100),
  date: z.string().min(8),
  amount,
  description: z.string().trim().min(2).max(500),
  projectId: z.string().optional().transform((v) => (v ? v : undefined)),
};

export const quickEntrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("income"), type: z.enum(Object.keys(INCOME_TYPES) as [keyof typeof INCOME_TYPES]), method: z.enum(["CASH", "BANK"]), ...common }),
  z.object({
    kind: z.literal("expense"),
    type: z.enum(Object.keys(EXPENSE_TYPES) as [keyof typeof EXPENSE_TYPES]),
    method: z.enum(["CASH", "BANK"]),
    /** Bought on credit: books a payable instead of paying now. */
    onCredit: z.union([z.literal("on"), z.literal("true"), z.boolean()]).optional().transform((v) => v === "on" || v === "true" || v === true),
    ...common,
  }),
  z.object({ kind: z.literal("transfer"), from: z.enum(["CASH", "BANK"]), to: z.enum(["CASH", "BANK"]), ...common }).refine((v) => v.from !== v.to, "Choose two different accounts"),
]);
export type QuickEntry = z.infer<typeof quickEntrySchema>;

/** Pure: turns a friendly form into a balanced double-entry (so users never type debits/credits by hand). */
export function toJournal(q: QuickEntry): EntryInput {
  const base = { idempotencyKey: q.idempotencyKey, date: new Date(q.date), description: q.description, projectId: q.projectId };
  const amt = q.amount;
  if (q.kind === "income") {
    const t = INCOME_TYPES[q.type];
    return { ...base, category: t.label, paymentMethod: METHODS[q.method].label, lines: [{ accountCode: METHODS[q.method].account, debit: amt, credit: "0" }, { accountCode: t.account, debit: "0", credit: amt }] };
  }
  if (q.kind === "expense") {
    const t = EXPENSE_TYPES[q.type];
    const settles = q.type === "SUPPLIER_PAYMENT";
    const credit = q.onCredit && !settles ? "2000" : METHODS[q.method].account;
    return { ...base, category: t.label, paymentMethod: q.onCredit && !settles ? "On credit" : METHODS[q.method].label, lines: [{ accountCode: t.account, debit: amt, credit: "0" }, { accountCode: credit, debit: "0", credit: amt }] };
  }
  return { ...base, category: "Account transfer", paymentMethod: `${METHODS[q.from].label} to ${METHODS[q.to].label}`, lines: [{ accountCode: METHODS[q.to].account, debit: amt, credit: "0" }, { accountCode: METHODS[q.from].account, debit: "0", credit: amt }] };
}

export async function recordQuickEntry(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.enter");
  return recordQuickEntryAs(actor.id, raw, client);
}

/** Authorisation-free core (caller must have checked a permission or live grant). Always creates a PENDING entry. */
export async function recordQuickEntryAs(actorId: string, raw: unknown, client: PrismaClient = defaultDb) {
  const q = quickEntrySchema.parse(raw);
  if (q.projectId && !(await client.project.findUnique({ where: { id: q.projectId }, select: { id: true } }))) throw new LedgerError("Project not found", "NOT_FOUND");
  return createEntryAs(actorId, toJournal(q), client);
}

export interface EntryQuery { status?: string; projectId?: string; from?: string; to?: string; q?: string; page?: number; pageSize?: number }

export async function listEntries(actor: Actor, q: EntryQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.view");
  const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
  const page = Math.max(q.page ?? 1, 1);
  const validDate = (s?: string) => (s && !Number.isNaN(new Date(s).getTime()) ? new Date(s) : undefined);
  const from = validDate(q.from);
  const to = validDate(q.to);
  const where: Prisma.JournalEntryWhereInput = {
    ...(q.status && ["PENDING_APPROVAL", "POSTED", "REJECTED"].includes(q.status) ? { status: q.status as "POSTED" } : {}),
    ...(q.projectId ? { projectId: q.projectId } : {}),
    ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(q.q?.trim() ? { OR: [{ description: { contains: q.q.trim(), mode: "insensitive" } }, { txId: { contains: q.q.trim(), mode: "insensitive" } }] } : {}),
  };
  const [total, rows] = await Promise.all([
    client.journalEntry.count({ where }),
    client.journalEntry.findMany({ where, orderBy: [{ date: "desc" }, { createdAt: "desc" }], skip: (page - 1) * pageSize, take: pageSize, include: { lines: true, project: { select: { code: true, name: true } } } }),
  ]);
  return {
    total, page, pageSize, pages: Math.max(Math.ceil(total / pageSize), 1),
    items: rows.map(({ lines, ...e }) => ({ ...e, total: sumMinor(lines.map((l) => toMinor(l.debit.toString()))) })),
  };
}

export async function getEntry(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.view");
  const e = await client.journalEntry.findUnique({
    where: { id },
    include: { lines: { include: { account: true } }, project: true, reversedBy: { select: { id: true, txId: true } }, reverses: { select: { id: true, txId: true } } },
  });
  if (!e) return null;
  const users = await client.user.findMany({ where: { id: { in: [e.createdById, e.approvedById].filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true } });
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.name ?? null;
  const audits = await client.auditEvent.findMany({ where: { entity: "JournalEntry", entityId: id }, orderBy: { at: "asc" }, select: { action: true, at: true, userId: true, metadata: true } });
  return { entry: e, createdBy: name(e.createdById), approvedBy: name(e.approvedById), audits };
}
