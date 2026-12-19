import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan, ForbiddenError } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { VERIFIED_PRICE_PKR, whatsappLink } from "@/lib/verified";
import { notifyAdmins, notifyUser } from "@/server/notifications";
import { WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

export const decisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]) });

/** The person asks for the tick. A second click while one request is waiting just returns the same request. */
export async function requestVerification(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "verification.request.own");
  if (actor.role === "SUPER_ADMIN") throw new WorkError("Administrators do not need the tick");
  const me = await client.user.findUnique({ where: { id: actor.id }, select: { name: true, username: true, verifiedAt: true, status: true } });
  if (!me || me.status !== "ACTIVE") throw new ForbiddenError();
  if (me.verifiedAt) throw new WorkError("You already have the verified tick");
  let created = false;
  const request = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`verify:${actor.id}`}))`;
    const waiting = await tx.verificationRequest.findFirst({ where: { userId: actor.id, status: "PENDING" } });
    if (waiting) return waiting;
    created = true;
    const row = await tx.verificationRequest.create({ data: { userId: actor.id } });
    await audit({ userId: actor.id, action: "verification.request", entity: "VerificationRequest", entityId: row.id }, tx);
    return row;
  });
  if (created) await notifyAdmins({ kind: "verification.request", title: `${me.name} (@${me.username}) wants the blue tick (Rs ${VERIFIED_PRICE_PKR})`, body: "Check the payment on WhatsApp, then approve.", link: "/dashboard/approvals" }, client);
  return { request, whatsappUrl: whatsappLink(me.name, me.username) };
}

/** What the person's own account page needs. */
export async function myVerification(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "verification.request.own");
  const me = await client.user.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true, username: true, verifiedAt: true } });
  const waiting = me.verifiedAt ? null : await client.verificationRequest.findFirst({ where: { userId: actor.id, status: "PENDING" }, select: { id: true } });
  return { verified: Boolean(me.verifiedAt), pending: Boolean(waiting), whatsappUrl: whatsappLink(me.name, me.username) };
}

/** Requests waiting for an administrator. */
export async function pendingVerifications(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "verification.manage");
  return client.verificationRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, createdAt: true, user: { select: { name: true, username: true, role: true } } },
  });
}

/** Approve gives the lifetime tick. Reject keeps the account as it is. Nobody decides their own request; one request is decided once. */
export async function decideVerification(actor: Actor, requestId: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "verification.manage");
  const { decision } = decisionSchema.parse(raw);
  const req = await client.verificationRequest.findUnique({ where: { id: requestId }, select: { id: true, userId: true } });
  if (!req) throw new WorkError("Request not found", "NOT_FOUND");
  if (req.userId === actor.id) throw new ForbiddenError("You cannot decide your own request");
  const approved = decision === "APPROVE";
  await client.$transaction(async (tx) => {
    const n = await tx.verificationRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: approved ? "APPROVED" : "REJECTED", decidedById: actor.id, decidedAt: new Date() } });
    if (n.count !== 1) throw new WorkError("This request was already decided");
    if (approved) await tx.user.update({ where: { id: req.userId }, data: { verifiedAt: new Date() } });
    await audit({ userId: actor.id, action: approved ? "verification.approve" : "verification.reject", entity: "VerificationRequest", entityId: requestId, metadata: { employeeUserId: req.userId } }, tx);
  });
  await notifyUser(req.userId, { kind: "verification.decision", title: approved ? "Your blue verified tick is active. Congratulations!" : "Your blue tick request was not approved", link: "/account/security" }, client);
  return { approved };
}
