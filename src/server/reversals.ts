import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertCan, ForbiddenError } from "@/lib/rbac";
import { LedgerError, postReversal } from "@/server/ledger";
import { notifyAdmins, notifyUser } from "@/server/notifications";

type Actor = { id: string; role: Role };

const reasonSchema = z.string().trim().min(3, "A reason is required").max(300);

/**
 * Maker-checker for reversals. Step 1: one finance user ASKS for a posted entry to be reversed (nothing changes in the books).
 * Step 2 (`decideReversal`): a DIFFERENT user, who did not enter the original either, approves and the mirror entry is posted.
 */
export async function requestReversal(actor: Actor, entryId: string, reasonRaw: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.reverse");
  const reason = reasonSchema.parse(reasonRaw);
  const req = await client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "JournalEntry" WHERE "id" = ${entryId} FOR UPDATE`; // serialize with a concurrent approval of the same entry
    const orig = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { reversedBy: { select: { id: true } } } });
    if (!orig) throw new LedgerError("Entry not found", "NOT_FOUND");
    if (orig.status !== "POSTED") throw new LedgerError("Only posted entries can be reversed", "STATE");
    if (orig.reversedBy || orig.reversesId) throw new LedgerError("Entry already reversed (or is itself a reversal)", "STATE");
    // One open request per entry (also enforced by a partial unique index).
    if (await tx.reversalRequest.findFirst({ where: { entryId, status: "PENDING" }, select: { id: true } })) throw new LedgerError("A reversal is already waiting for approval", "STATE");
    const r = await tx.reversalRequest.create({ data: { entryId, reason, requestedById: actor.id } });
    await audit({ userId: actor.id, action: "finance.reversal_requested", entity: "JournalEntry", entityId: entryId, metadata: { requestId: r.id, reason } }, tx);
    return { r, txId: orig.txId };
  });
  await notifyAdmins({ kind: "REVERSAL_REQUESTED", title: `Reversal requested for ${req.txId}`, body: reason, link: `/dashboard/finance/${entryId}` }, client);
  return req.r;
}

export async function decideReversal(actor: Actor, requestId: string, decision: "APPROVE" | "REJECT", noteRaw: string | undefined, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.reverse"); // authorize before any lookup
  const note = (noteRaw ?? "").trim().slice(0, 300);
  if (decision === "REJECT" && note.length < 3) throw new LedgerError("Tell the requester why it was rejected", "INVALID");
  const out = await client.$transaction(async (tx) => {
    const req = await tx.reversalRequest.findUnique({ where: { id: requestId }, include: { entry: { select: { id: true, txId: true, createdById: true } } } });
    if (!req) throw new LedgerError("Request not found", "NOT_FOUND");
    await tx.$queryRaw`SELECT "id" FROM "JournalEntry" WHERE "id" = ${req.entryId} FOR UPDATE`;
    if (req.requestedById === actor.id) throw new ForbiddenError("A reversal must be approved by a different user than the one who requested it");
    if (decision === "APPROVE" && req.entry.createdById === actor.id) throw new ForbiddenError("An entry must be reversed by a different user than the one who created it");
    // Single winner for concurrent decisions: only a still-PENDING row can move.
    const moved = await tx.reversalRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note || null } });
    if (moved.count !== 1) throw new LedgerError("This request was already decided", "STATE");
    const rev = decision === "APPROVE" ? await postReversal(tx, req.entryId, actor.id, req.reason) : null;
    await audit({ userId: actor.id, action: decision === "APPROVE" ? "finance.entry_reversed" : "finance.reversal_rejected", entity: "JournalEntry", entityId: req.entryId, metadata: { requestId, requestedBy: req.requestedById, ...(rev ? { reversal: rev.txId } : {}), reason: decision === "APPROVE" ? req.reason : note } }, tx);
    return { req, rev };
  });
  await notifyUser(out.req.requestedById, { kind: "REVERSAL_DECIDED", title: `Reversal of ${out.req.entry.txId} ${decision === "APPROVE" ? "approved" : "rejected"}`, body: note || undefined, link: `/dashboard/finance/${out.req.entryId}` }, client);
  return out.rev;
}

export async function pendingReversals(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "finance.reverse");
  return client.reversalRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 100, include: { entry: { select: { id: true, txId: true, description: true } } } });
}