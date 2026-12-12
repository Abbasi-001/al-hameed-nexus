import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertCan, assertCanApprove, ForbiddenError } from "@/lib/rbac";
import { sumMinor, toDecimalString, toMinor } from "@/lib/money";

export class LedgerError extends Error {
  constructor(message: string, readonly code: "UNBALANCED" | "NOT_FOUND" | "STATE" | "INVALID") {
    super(message);
    this.name = "LedgerError";
  }
}

export const entrySchema = z.object({
  idempotencyKey: z.string().min(8).max(100),
  date: z.coerce.date(),
  description: z.string().trim().min(2).max(500),
  projectId: z.string().optional(),
  category: z.string().max(60).optional(),
  paymentMethod: z.string().max(40).optional(),
  lines: z
    .array(
      z.object({
        accountCode: z.string().min(1),
        debit: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"),
        credit: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"),
      }),
    )
    .min(2),
});
export type EntryInput = z.infer<typeof entrySchema>;

type Actor = { id: string; role: Role };

async function nextTxId(tx: Prisma.TransactionClient, date: Date): Promise<string> {
  const year = date.getUTCFullYear();
  const c = await tx.counter.upsert({ where: { key: `tx-${year}` }, update: { value: { increment: 1 } }, create: { key: `tx-${year}`, value: 1 } });
  return `TX-${year}-${String(c.value).padStart(6, "0")}`;
}

/** Refuse entries dated inside a closed period (the DB trigger is the backstop). */
async function assertPeriodOpen(client: Prisma.TransactionClient | PrismaClient, date: Date) {
  const c = await client.company.findUnique({ where: { id: 1 }, select: { booksClosedThrough: true } });
  // The boundary is the START of the closing day, so the whole closing day (any time of day) is locked.
  if (c?.booksClosedThrough && date.getTime() < c.booksClosedThrough.getTime() + 86_400_000) throw new LedgerError(`The books are closed through ${c.booksClosedThrough.toISOString().slice(0, 10)}; choose a later date`, "STATE");
}

/** A replayed idempotency key may only return the caller's OWN entry (never leak another user's). */
type Replayable = { createdById: string; description: string; date: Date; projectId: string | null; lines: { debit: { toString(): string } }[] };
function replayOwn<T extends Replayable>(existing: T, actorId: string, input: { description: string; date: Date; projectId?: string; totalDebit: bigint }) {
  if (existing.createdById !== actorId) throw new LedgerError("This request id was already used. Reload the form and try again.", "STATE");
  // Same key but different content = a client bug or tampering; never silently answer with the old entry.
  const same =
    existing.description === input.description &&
    existing.date.toISOString().slice(0, 10) === input.date.toISOString().slice(0, 10) &&
    (existing.projectId ?? null) === (input.projectId ?? null) &&
    sumMinor(existing.lines.map((l) => toMinor(l.debit.toString()))) === input.totalDebit;
  if (!same) throw new LedgerError("This request id was already used for a different entry. Reload the form and try again.", "STATE");
  return { entry: existing, duplicate: true as const };
}

/** Create a balanced entry in PENDING_APPROVAL. Re-sending the same idempotency key returns the original entry. */
export async function createEntry(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.enter");
  return createEntryAs(actor.id, raw, client);
}

/**
 * Authorisation-free core: the CALLER must already have checked permission (admin finance.enter, or a live employee grant).
 * The entry is always created PENDING_APPROVAL by `actorId`; approval stays with a different administrator.
 */
export async function createEntryAs(actorId: string, raw: unknown, client: PrismaClient = defaultDb) {
  const input = entrySchema.parse(raw);

  const lines = input.lines.map((l) => ({ code: l.accountCode, debit: toMinor(l.debit), credit: toMinor(l.credit) }));
  for (const l of lines) {
    if ((l.debit > 0n) === (l.credit > 0n)) throw new LedgerError("Each line must have either a debit or a credit", "INVALID");
  }
  if (sumMinor(lines.map((l) => l.debit)) !== sumMinor(lines.map((l) => l.credit))) {
    throw new LedgerError("Entry is not balanced: total debits must equal total credits", "UNBALANCED");
  }

  const existing = await client.journalEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { lines: true } });
  const replayInput = { description: input.description, date: input.date, projectId: input.projectId, totalDebit: sumMinor(lines.map((l) => l.debit)) };
  if (existing) return replayOwn(existing, actorId, replayInput);
  await assertPeriodOpen(client, input.date);

  try {
    const entry = await client.$transaction(async (tx) => {
      const accounts = await tx.account.findMany({ where: { code: { in: lines.map((l) => l.code) }, active: true } });
      const byCode = new Map(accounts.map((a) => [a.code, a.id]));
      for (const l of lines) if (!byCode.has(l.code)) throw new LedgerError(`Unknown or inactive account ${l.code}`, "NOT_FOUND");
      const created = await tx.journalEntry.create({
        data: {
          txId: await nextTxId(tx, input.date),
          idempotencyKey: input.idempotencyKey,
          date: input.date,
          description: input.description,
          projectId: input.projectId,
          category: input.category,
          paymentMethod: input.paymentMethod,
          createdById: actorId,
          lines: { create: lines.map((l) => ({ accountId: byCode.get(l.code)!, debit: toDecimalString(l.debit), credit: toDecimalString(l.credit) })) },
        },
        include: { lines: true },
      });
      await audit({ userId: actorId, action: "finance.entry_created", entity: "JournalEntry", entityId: created.id, metadata: { txId: created.txId } }, tx);
      return created;
    });
    return { entry, duplicate: false as const };
  } catch (e) {
    // Lost a race with a concurrent request using the same key: return the winner instead of failing.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const winner = await client.journalEntry.findUniqueOrThrow({ where: { idempotencyKey: input.idempotencyKey }, include: { lines: true } });
      return replayOwn(winner, actorId, replayInput);
    }
    throw e;
  }
}

/**
 * Approve a pending entry. Default policy: the approver must differ from the creator (separation of duties).
 * Optional company policy `selfApprovalLimit` (>0) lets a Super Admin approve their own entry up to that amount;
 * such approvals are flagged in the audit log.
 */
export async function approveEntry(actor: Actor, entryId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.approve"); // authorize BEFORE looking anything up (no entry-existence oracle)
  return client.$transaction(async (tx) => {
    const entry = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { lines: true } });
    if (!entry) throw new LedgerError("Entry not found", "NOT_FOUND");
    await assertPeriodOpen(tx, entry.date);
    let selfApproved = false;
    if (entry.createdById === actor.id) {
      assertCan(actor.role, "finance.approve");
      const company = await tx.company.findUnique({ where: { id: 1 }, select: { selfApprovalLimit: true } });
      const limit = toMinor(company?.selfApprovalLimit.toString() ?? "0");
      const total = sumMinor(entry.lines.map((l) => toMinor(l.debit.toString())));
      if (limit <= 0n || total > limit) throw new ForbiddenError("Entry and approval must be done by different users");
      selfApproved = true;
    } else assertCanApprove(actor.role, entry.createdById, actor.id);
    const r = await tx.journalEntry.updateMany({ where: { id: entryId, status: "PENDING_APPROVAL" }, data: { status: "POSTED", approvedById: actor.id, approvedAt: new Date() } });
    if (r.count !== 1) throw new LedgerError(`Entry is ${entry.status}, cannot approve`, "STATE");
    await audit({ userId: actor.id, action: "finance.entry_approved", entity: "JournalEntry", entityId: entryId, metadata: { selfApproved } }, tx);
  });
}

/** Reject a pending entry (it never affects balances). The reason is kept in the audit trail. */
export async function rejectEntry(actor: Actor, entryId: string, reason: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.approve");
  const why = z.string().trim().min(3).max(300).parse(reason);
  return client.$transaction(async (tx) => {
    const r = await tx.journalEntry.updateMany({ where: { id: entryId, status: "PENDING_APPROVAL" }, data: { status: "REJECTED", approvedById: actor.id, approvedAt: new Date() } });
    if (r.count !== 1) throw new LedgerError("Only pending entries can be rejected", "STATE");
    await audit({ userId: actor.id, action: "finance.entry_rejected", entity: "JournalEntry", entityId: entryId, metadata: { reason: why } }, tx);
  });
}

/**
 * Post the mirror entry of an APPROVED reversal request. Not reachable from any route: the only caller is
 * `decideReversal` (maker-checker), and a DB trigger refuses a reversal row without an approved request by the same approver.
 */
export async function postReversal(tx: Prisma.TransactionClient, entryId: string, approverId: string, reason: string) {
  const orig = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { lines: true, reversedBy: true } });
  if (!orig) throw new LedgerError("Entry not found", "NOT_FOUND");
  if (orig.status !== "POSTED") throw new LedgerError("Only posted entries can be reversed", "STATE");
  if (orig.reversedBy || orig.reversesId) throw new LedgerError("Entry already reversed (or is itself a reversal)", "STATE");
  // Separation of duties: whoever entered a transaction cannot also approve undoing it.
  if (orig.createdById === approverId) throw new ForbiddenError("An entry must be reversed by a different user than the one who created it");
  const rev = await tx.journalEntry.create({
    data: {
      txId: await nextTxId(tx, new Date()),
      idempotencyKey: `reversal-of-${orig.id}`,
      date: new Date(),
      description: `REVERSAL of ${orig.txId}: ${reason}`.slice(0, 500),
      projectId: orig.projectId,
      category: orig.category,
      currency: orig.currency,
      status: "POSTED",
      createdById: approverId,
      approvedById: approverId,
      approvedAt: new Date(),
      reversesId: orig.id,
      lines: { create: orig.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit })) },
    },
  });
  return rev;
}
/** Net balance per account from POSTED entries only, as exact decimal strings (debit - credit). */
export async function trialBalance(client: PrismaClient = defaultDb) {
  const rows = await client.$queryRaw<{ code: string; name: string; type: string; debit: string; credit: string }[]>`
    SELECT a.code, a.name, a.type::text AS type,
           COALESCE(SUM(l.debit),0)::text AS debit, COALESCE(SUM(l.credit),0)::text AS credit
    FROM "Account" a
    LEFT JOIN "JournalLine" l ON l."accountId" = a.id
    LEFT JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED'
    WHERE e.id IS NOT NULL OR l.id IS NULL
    GROUP BY a.code, a.name, a.type ORDER BY a.code`;
  return rows.map((r) => ({ ...r, net: toDecimalString(toMinor(r.debit) - toMinor(r.credit)) }));
}
