import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";

type Actor = { id: string; role: Role };

/** Never throws into the caller: a failed notice must not roll back or fail the real action. */
async function safe(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    console.error("Notification failed:", e instanceof Error ? e.message : "unknown");
  }
}

/** A notice for one login (an employee). Titles/bodies are short and carry no money amounts. */
export function notifyUser(userId: string | null | undefined, n: { kind: string; title: string; body?: string; link?: string }, client: PrismaClient = defaultDb) {
  if (!userId) return Promise.resolve();
  return safe(() => client.notification.create({ data: { audience: "EMPLOYEE", userId, kind: n.kind, title: n.title.slice(0, 160), body: n.body?.slice(0, 500) ?? null, link: n.link ?? null } }));
}

/** A notice shared by all administrators. */
export function notifyAdmins(n: { kind: string; title: string; body?: string; link?: string }, client: PrismaClient = defaultDb) {
  return safe(() => client.notification.create({ data: { audience: "SUPER_ADMIN", kind: n.kind, title: n.title.slice(0, 160), body: n.body?.slice(0, 500) ?? null, link: n.link ?? null } }));
}

/** My own notices only (employees); administrators see the shared admin notices. */
export async function myNotifications(actor: Actor, client: PrismaClient = defaultDb) {
  const where = actor.role === "SUPER_ADMIN" ? { audience: "SUPER_ADMIN" as const, userId: null } : { userId: actor.id };
  const [rows, unread] = await Promise.all([
    client.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, kind: true, title: true, body: true, link: true, readAt: true, createdAt: true } }),
    client.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { rows, unread };
}

export async function markMyNotificationsRead(actor: Actor, client: PrismaClient = defaultDb) {
  const where = actor.role === "SUPER_ADMIN" ? { audience: "SUPER_ADMIN" as const, userId: null } : { userId: actor.id };
  const r = await client.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: new Date() } });
  return r.count;
}