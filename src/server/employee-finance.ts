import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { ForbiddenError } from "@/lib/rbac";
import { sumMinor, toDecimalString, toMinor } from "@/lib/money";
import { rateLimit } from "@/lib/ratelimit";
import { AuthError } from "@/server/auth";
import { recordQuickEntryAs } from "@/server/finance";
import { employeeFor, WorkError } from "@/server/tasks";
import { hasGrant } from "@/server/employee-access";

type Actor = { id: string; role: Role };
const PAGE = 50;

/** A live grant is required on EVERY call (revocation is immediate). Admins use the admin finance screens, not this one. */
async function requireFinanceGrant(actor: Actor, client: PrismaClient) {
  if (actor.role !== "EMPLOYEE" || !(await hasGrant(actor, "finance.enter.own", client)) || !(await employeeFor(actor, client))) throw new ForbiddenError("Finance entry has not been enabled for your account");
}

const DAY_MS = 86_400_000;
const MAX_DAYS_BACK = 90;

/** Employee entries must be dated between 90 days ago and tomorrow (company clocks differ by a day); format YYYY-MM-DD. */
function assertSaneDate(raw: unknown) {
  const d = (raw as { date?: unknown } | null)?.date;
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new WorkError("Enter the date as YYYY-MM-DD");
  const t = Date.parse(d);
  if (t > Date.now() + DAY_MS || t < Date.now() - MAX_DAYS_BACK * DAY_MS) throw new WorkError(`The date must be within the last ${MAX_DAYS_BACK} days and not in the future`);
}

/** The employee's CURRENT project assignments only: an unassigned project must look exactly like a missing one. */
async function assignedProjectIds(actor: Actor, client: PrismaClient): Promise<string[]> {
  const emp = await employeeFor(actor, client);
  if (!emp) return [];
  const rows = await client.projectAssignment.findMany({ where: { employeeId: emp.id, endedAt: null, project: { status: { not: "CANCELLED" } } }, select: { projectId: true } });
  return rows.map((r) => r.projectId);
}

const MAX_ENTRIES_PER_HOUR = 60;

/** The employee submits an entry; it is ALWAYS pending and only a different administrator can approve it. */
export async function recordMyEntry(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  await requireFinanceGrant(actor, client);
  if (!rateLimit(`myfin:${actor.id}`, MAX_ENTRIES_PER_HOUR, 60 * 60_000).ok) throw new AuthError("Too many entries in the last hour. Try again later.", "RATE_LIMITED");
  assertSaneDate(raw);
  const projectId = (raw as { projectId?: unknown } | null)?.projectId;
  if (typeof projectId === "string" && projectId !== "" && !(await assignedProjectIds(actor, client)).includes(projectId)) throw new WorkError("Project not found", "NOT_FOUND");
  const { entry, duplicate } = await recordQuickEntryAs(actor.id, raw, client);
  return { id: entry.id, txId: entry.txId, duplicate };
}
/** Only the caller's OWN entries; no balances, no accounts, no other users' data, no approver identity. */
export async function myEntries(actor: Actor, client: PrismaClient = defaultDb) {
  await requireFinanceGrant(actor, client);
  const rows = await client.journalEntry.findMany({
    where: { createdById: actor.id },
    orderBy: { createdAt: "desc" },
    take: PAGE,
    select: { id: true, txId: true, date: true, description: true, category: true, paymentMethod: true, status: true, project: { select: { code: true, name: true } }, lines: { select: { debit: true } } },
  });
  return rows.map(({ lines, ...e }) => ({ ...e, amount: toDecimalString(sumMinor(lines.map((l) => toMinor(l.debit.toString())))) }));
}

/** Project choices for the entry form: only projects the employee is assigned to; id/code/name only. */
export async function financeProjectChoices(actor: Actor, client: PrismaClient = defaultDb) {
  await requireFinanceGrant(actor, client);
  const ids = await assignedProjectIds(actor, client);
  if (ids.length === 0) return [];
  return client.project.findMany({ where: { id: { in: ids }, status: { not: "CANCELLED" } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
}