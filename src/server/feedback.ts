import { z } from "zod";
import type { FeedbackStatus, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan, ForbiddenError } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { notifyAdmins, notifyUser } from "@/server/notifications";
import { WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

export const KINDS = { BUG: "Something is broken", CHANGE: "I want a change" } as const;
export const STATUS_LABEL: Record<FeedbackStatus, string> = { OPEN: "New", IN_PROGRESS: "In progress", DONE: "Done", DECLINED: "Declined" };
export const FEEDBACK_STATUSES = ["OPEN", "IN_PROGRESS", "DONE", "DECLINED"] as const;

/** Only a plain page path is kept (no query string, no host), so nothing private can ride along in the link. */
const pageField = z.string().trim().max(300).optional().transform((v) => {
  if (!v || !v.startsWith("/") || v.startsWith("//")) return null;
  const p = v.split(/[?#]/)[0]!.slice(0, 200);
  return /^[\w\-./[\]]+$/.test(p) ? p : null;
});

export const submitSchema = z.object({
  kind: z.enum(["BUG", "CHANGE"]),
  message: z.string().trim().min(5, "Write a few words (at least 5 characters)").max(2000, "Keep it under 2000 characters"),
  page: pageField,
});
export const updateSchema = z.object({
  status: z.enum(FEEDBACK_STATUSES),
  note: z.string().trim().max(500, "Keep the reply under 500 characters").optional(),
});

export async function submitReport(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "feedback.submit.own");
  const d = submitSchema.parse(raw);
  const me = await client.user.findUnique({ where: { id: actor.id }, select: { name: true, status: true } });
  if (!me || me.status !== "ACTIVE") throw new ForbiddenError();
  const row = await client.$transaction(async (tx) => {
    const r = await tx.feedbackReport.create({ data: { authorId: actor.id, kind: d.kind, message: d.message, page: d.page } });
    await audit({ userId: actor.id, action: "feedback.submit", entity: "FeedbackReport", entityId: r.id, metadata: { kind: d.kind } }, tx);
    return r;
  });
  await notifyAdmins({ kind: "feedback.new", title: `${d.kind === "BUG" ? "Problem" : "Change request"} from ${me.name}`, body: d.message.slice(0, 200), link: "/dashboard/changes" }, client);
  return row;
}

/** The author's own recent reports, with the administrator's reply. */
export async function myReports(actor: Actor, take = 8, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "feedback.submit.own");
  return client.feedbackReport.findMany({ where: { authorId: actor.id }, orderBy: { createdAt: "desc" }, take, select: { id: true, kind: true, message: true, status: true, adminNote: true, createdAt: true } });
}

export async function listReports(actor: Actor, status?: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "feedback.manage");
  const s = (FEEDBACK_STATUSES as readonly string[]).includes(status ?? "") ? (status as FeedbackStatus) : undefined;
  const [rows, counts] = await Promise.all([
    client.feedbackReport.findMany({
      where: s ? { status: s } : {},
      orderBy: [{ createdAt: "desc" }],
      take: 200,
      select: { id: true, kind: true, message: true, page: true, status: true, adminNote: true, createdAt: true, author: { select: { name: true, username: true } } },
    }),
    client.feedbackReport.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const count = Object.fromEntries(FEEDBACK_STATUSES.map((k) => [k, counts.find((c) => c.status === k)?._count._all ?? 0])) as Record<FeedbackStatus, number>;
  return { rows, count };
}

/** An administrator moves a report along and may leave a short reply. The author is told; the change is audited. */
export async function updateReport(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "feedback.manage");
  const d = updateSchema.parse(raw);
  const prior = await client.feedbackReport.findUnique({ where: { id }, select: { id: true, authorId: true, status: true, adminNote: true } });
  if (!prior) throw new WorkError("Report not found", "NOT_FOUND");
  const note = d.note ? d.note : null;
  const changed = prior.status !== d.status || (note ?? null) !== (prior.adminNote ?? null);
  if (!changed) return prior;
  await client.$transaction(async (tx) => {
    await tx.feedbackReport.update({ where: { id }, data: { status: d.status, adminNote: note, handledById: actor.id, handledAt: new Date() } });
    await audit({ userId: actor.id, action: "feedback.update", entity: "FeedbackReport", entityId: id, metadata: { from: prior.status, to: d.status } }, tx);
  });
  await notifyUser(prior.authorId, { kind: "feedback.update", title: `Your report is now: ${STATUS_LABEL[d.status]}`, body: note ?? undefined, link: "/portal" }, client);
  return { ...prior, status: d.status, adminNote: note };
}
