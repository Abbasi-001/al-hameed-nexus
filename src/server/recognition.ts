import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan, can, ForbiddenError } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { MONTH_RE, todayPkt } from "@/lib/datetime";
import { notifyUser } from "@/server/notifications";
import { WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

export const chooseSchema = z.object({
  userId: z.string().min(1, "Choose an employee"),
  month: z.string().regex(MONTH_RE, "Use YYYY-MM"),
  note: z.string().trim().max(300, "Keep the note under 300 characters").optional(),
});

/** Employees and administrators see the winner; clients never do. */
function assertCanSee(role: Role): void {
  if (!(role === "EMPLOYEE" || can(role, "dashboard.view"))) throw new ForbiddenError();
}

export interface Winner {
  month: string;
  userId: string;
  name: string;
  position: string | null;
  note: string | null;
  hasPhoto: boolean;
  verified: boolean;
}

const winnerSelect = { month: true, userId: true, note: true, user: { select: { name: true, avatarPath: true, verifiedAt: true, employeeOf: { select: { position: true } } } } } as const;
type WinnerRow = { month: string; userId: string; note: string | null; user: { name: string; avatarPath: string | null; verifiedAt: Date | null; employeeOf: { position: string | null } | null } };
const toWinner = (r: WinnerRow): Winner => ({ month: r.month, userId: r.userId, name: r.user.name, position: r.user.employeeOf?.position ?? null, note: r.note, hasPhoto: Boolean(r.user.avatarPath), verified: Boolean(r.user.verifiedAt) });

/** An administrator picks (or replaces) the Employee of the Month. The pick is audited and the winner is told. */
export async function chooseEmployeeOfMonth(actor: Actor, raw: unknown, client: PrismaClient = defaultDb): Promise<Winner> {
  assertCan(actor.role, "recognition.manage");
  const d = chooseSchema.parse(raw);
  if (d.month > todayPkt().slice(0, 7)) throw new WorkError("You cannot pick a winner for a future month");
  const winner = await client.user.findFirst({ where: { id: d.userId, role: "EMPLOYEE", status: "ACTIVE" }, select: { id: true } });
  if (!winner) throw new WorkError("Choose an active employee who has a login");
  const note = d.note ? d.note : null;
  const { prior } = await client.$transaction(async (tx) => {
    const prior = await tx.employeeOfMonth.findUnique({ where: { month: d.month } });
    const saved = await tx.employeeOfMonth.upsert({
      where: { month: d.month },
      create: { month: d.month, userId: d.userId, note, chosenById: actor.id },
      update: { userId: d.userId, note, chosenById: actor.id },
    });
    await audit({ userId: actor.id, action: prior ? "recognition.replace" : "recognition.choose", entity: "EmployeeOfMonth", entityId: saved.id, metadata: { month: d.month, employeeUserId: d.userId, previousUserId: prior?.userId ?? null } }, tx);
    return { prior };
  });
  if (prior?.userId !== d.userId) {
    await notifyUser(d.userId, { kind: "recognition.chosen", title: `You are Employee of the Month for ${d.month}. Well done!`, body: note ?? undefined, link: "/portal" }, client);
  }
  const row = await client.employeeOfMonth.findUniqueOrThrow({ where: { month: d.month }, select: winnerSelect });
  return toWinner(row);
}

/** The most recent winner (what every employee sees on the portal). */
export async function latestWinner(actor: Actor, client: PrismaClient = defaultDb): Promise<Winner | null> {
  assertCanSee(actor.role);
  const row = await client.employeeOfMonth.findFirst({ orderBy: { month: "desc" }, select: winnerSelect });
  return row ? toWinner(row) : null;
}

/** Past winners, newest first. */
export async function recentWinners(actor: Actor, take = 12, client: PrismaClient = defaultDb): Promise<Winner[]> {
  assertCanSee(actor.role);
  const rows = await client.employeeOfMonth.findMany({ orderBy: { month: "desc" }, take, select: winnerSelect });
  return rows.map(toWinner);
}

/** Stored picture path of a month's winner, so the portal can show it. Only winners' pictures are ever served this way. */
export async function winnerPhotoPath(actor: Actor, month: string, client: PrismaClient = defaultDb): Promise<string | null> {
  assertCanSee(actor.role);
  if (!MONTH_RE.test(month)) return null;
  const row = await client.employeeOfMonth.findUnique({ where: { month }, select: { user: { select: { avatarPath: true } } } });
  return row?.user.avatarPath ?? null;
}

/** Active employees with a login, for the chooser. */
export async function eligibleEmployees(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "recognition.manage");
  return client.user.findMany({ where: { role: "EMPLOYEE", status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, employeeOf: { select: { code: true } } } });
}
