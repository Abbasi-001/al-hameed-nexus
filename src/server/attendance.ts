import { z } from "zod";
import type { AttendanceStatus, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { ForbiddenError, assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { dayToDate, monthBounds, MONTH_RE, timePkt, todayPkt, workedText } from "@/lib/datetime";
import { notifyAdmins, notifyUser } from "@/server/notifications";
import { employeeFor, WorkError } from "@/server/tasks";

type Actor = { id: string; role: Role };

export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "LEAVE"] as const;
export const STATUS_LABEL: Record<AttendanceStatus, string> = { PRESENT: "Present", ABSENT: "Absent", LEAVE: "Leave" };
const HISTORY_DAYS = 60;

const reasonField = z.string().trim().min(5, "Write the reason (at least 5 characters)").max(500, "Keep the reason under 500 characters");
const dayField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine((s) => !Number.isNaN(dayToDate(s).getTime()) && dayToDate(s).toISOString().startsWith(s), "Invalid date");

export const markSchema = z
  .object({ status: z.enum(ATTENDANCE_STATUSES), reason: z.string().optional() })
  .superRefine((d, ctx) => {
    if (d.status === "LEAVE") {
      const r = reasonField.safeParse(d.reason ?? "");
      if (!r.success) ctx.addIssue({ code: "custom", path: ["reason"], message: r.error.issues[0]?.message ?? "Invalid reason" });
    }
  });

export const correctSchema = z.object({ userId: z.string().min(1), day: dayField, status: z.enum(ATTENDANCE_STATUSES), reason: reasonField });
export const decisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]) });
const monthField = z.string().regex(MONTH_RE, "Use YYYY-MM");

/** Today's choice by the signed-in employee. Present/Absent save at once; Leave waits for an administrator. */
export async function markMyAttendance(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.mark.own");
  const d = markSchema.parse(raw);
  const emp = await employeeFor(actor, client);
  if (!emp) throw new WorkError("No active employee profile is linked to this login", "NO_PROFILE");
  const day = dayToDate(todayPkt());
  const reason = d.status === "LEAVE" ? reasonField.parse(d.reason) : null;

  const result = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance:${actor.id}`}))`;
    const prior = await tx.attendance.findUnique({ where: { userId_day: { userId: actor.id, day } } });
    if (prior && (prior.leaveDecision === "APPROVED" || prior.leaveDecision === "REJECTED" || prior.correctionReason))
      throw new WorkError("An administrator has already decided today. Ask them to correct it.");
    const now = new Date();
    // Present is also the check-in: the first time it is pressed today the time is kept (never overwritten later).
    const needsCheckIn = d.status === "PRESENT" && !prior?.checkInAt;
    if (prior && prior.status === d.status && (d.status !== "LEAVE" || prior.leaveReason === reason) && !needsCheckIn) return { row: prior, changed: false };
    const data = d.status === "LEAVE"
      ? { status: d.status, leaveReason: reason, leaveDecision: "PENDING" as const }
      : { status: d.status, leaveReason: null, leaveDecision: null, ...(d.status === "PRESENT" ? { checkInAt: now, checkOutAt: null } : {}) };
    const row = prior
      ? await tx.attendance.update({ where: { id: prior.id }, data })
      : await tx.attendance.create({ data: { userId: actor.id, day, ...data } });
    await audit({ userId: actor.id, action: "attendance.mark", entity: "Attendance", entityId: row.id, metadata: { day: todayPkt(), status: d.status } }, tx);
    return { row, changed: true, checkedIn: needsCheckIn };
  });

  if (result.changed && d.status === "LEAVE") {
    const who = await client.user.findUnique({ where: { id: actor.id }, select: { name: true } });
    await notifyAdmins({ kind: "leave.request", title: `Leave request — ${who?.name ?? "employee"} (${todayPkt()})`, body: reason ?? undefined, link: "/dashboard/approvals" }, client);
  }
  if ("checkedIn" in result && result.checkedIn && result.row.checkInAt) {
    const who = await client.user.findUnique({ where: { id: actor.id }, select: { name: true } });
    await notifyAdmins({ kind: "attendance.in", title: `${who?.name ?? "Employee"} checked in at ${timePkt(result.row.checkInAt)}`, link: "/dashboard/attendance" }, client);
  }
  return result.row;
}

/** Check out: only after checking in today, only once, and never before the check-in time. */
export async function checkOutMyDay(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.mark.own");
  const emp = await employeeFor(actor, client);
  if (!emp) throw new WorkError("No active employee profile is linked to this login", "NO_PROFILE");
  const day = dayToDate(todayPkt());
  const row = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance:${actor.id}`}))`;
    const prior = await tx.attendance.findUnique({ where: { userId_day: { userId: actor.id, day } } });
    if (!prior || prior.status !== "PRESENT" || !prior.checkInAt) throw new WorkError("Press Present first to check in, then you can check out");
    if (prior.checkOutAt) throw new WorkError(`You already checked out at ${timePkt(prior.checkOutAt)}`);
    const now = new Date();
    const saved = await tx.attendance.update({ where: { id: prior.id }, data: { checkOutAt: now.getTime() < prior.checkInAt.getTime() ? prior.checkInAt : now } });
    await audit({ userId: actor.id, action: "attendance.checkout", entity: "Attendance", entityId: saved.id, metadata: { day: todayPkt() } }, tx);
    return saved;
  });
  const who = await client.user.findUnique({ where: { id: actor.id }, select: { name: true } });
  await notifyAdmins({ kind: "attendance.out", title: `${who?.name ?? "Employee"} checked out at ${timePkt(row.checkOutAt)}${workedText(row.checkInAt, row.checkOutAt) ? ` (${workedText(row.checkInAt, row.checkOutAt)})` : ""}`, link: "/dashboard/attendance" }, client);
  return row;
}

/** The employee's own last 60 days (newest first). */
export async function myAttendance(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.mark.own");
  const since = dayToDate(todayPkt());
  since.setUTCDate(since.getUTCDate() - (HISTORY_DAYS - 1));
  return client.attendance.findMany({
    where: { userId: actor.id, day: { gte: since } },
    orderBy: { day: "desc" },
    select: { id: true, day: true, status: true, leaveReason: true, leaveDecision: true, correctionReason: true, checkInAt: true, checkOutAt: true },
  });
}

/** Who is in, who has left and who has not marked yet, for one day (default today). Administrators only. */
export async function dayBoard(actor: Actor, day: string = todayPkt(), client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.manage");
  const employees = await client.employee.findMany({ where: { userId: { not: null }, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { userId: true, code: true, name: true } });
  const rows = await client.attendance.findMany({ where: { day: dayToDate(day) }, select: { userId: true, status: true, leaveDecision: true, checkInAt: true, checkOutAt: true } });
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  return employees.map((e) => ({ userId: e.userId as string, code: e.code, name: e.name, row: byUser.get(e.userId as string) ?? null }));
}

/** Leave requests waiting for an administrator. */
export async function pendingLeaves(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.manage");
  return client.attendance.findMany({
    where: { leaveDecision: "PENDING" },
    orderBy: { day: "asc" },
    take: 200,
    select: { id: true, day: true, leaveReason: true, user: { select: { name: true, employeeOf: { select: { code: true } } } } },
  });
}

/** Approve: the day stays Leave. Reject: the day becomes Absent. Nobody decides their own request. */
export async function decideLeave(actor: Actor, attendanceId: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.manage");
  const { decision } = decisionSchema.parse(raw);
  const row = await client.attendance.findUnique({ where: { id: attendanceId }, select: { id: true, userId: true, day: true } });
  if (!row) throw new WorkError("Leave request not found", "NOT_FOUND");
  if (row.userId === actor.id) throw new ForbiddenError("You cannot decide your own leave request");
  const approved = decision === "APPROVE";
  const updated = await client.$transaction(async (tx) => {
    // Only a still-PENDING request can be decided; a second click or a second admin loses cleanly.
    const n = await tx.attendance.updateMany({
      where: { id: attendanceId, leaveDecision: "PENDING" },
      data: { leaveDecision: approved ? "APPROVED" : "REJECTED", status: approved ? "LEAVE" : "ABSENT", decidedById: actor.id, decidedAt: new Date() },
    });
    if (n.count !== 1) throw new WorkError("This leave request was already decided");
    await audit({ userId: actor.id, action: approved ? "leave.approve" : "leave.reject", entity: "Attendance", entityId: attendanceId, metadata: { employeeUserId: row.userId, day: row.day.toISOString().slice(0, 10) } }, tx);
    return tx.attendance.findUniqueOrThrow({ where: { id: attendanceId } });
  });
  await notifyUser(row.userId, {
    kind: "leave.decision",
    title: approved ? `Your leave for ${row.day.toISOString().slice(0, 10)} was approved` : `Your leave for ${row.day.toISOString().slice(0, 10)} was not approved (marked Absent)`,
    link: "/portal",
  }, client);
  return updated;
}

/** An administrator fixes one employee-day. A written reason is mandatory and the change is audited. */
export async function correctDay(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.manage");
  const d = correctSchema.parse(raw);
  if (d.day > todayPkt()) throw new WorkError("You cannot record attendance for a future day");
  const emp = await client.employee.findFirst({ where: { userId: d.userId }, select: { id: true } });
  if (!emp) throw new WorkError("Employee not found", "NOT_FOUND");
  const day = dayToDate(d.day);
  const row = await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance:${d.userId}`}))`;
    const prior = await tx.attendance.findUnique({ where: { userId_day: { userId: d.userId, day } } });
    const data = d.status === "LEAVE"
      ? { status: d.status, leaveReason: prior?.leaveReason ?? d.reason, leaveDecision: "APPROVED" as const }
      : { status: d.status, leaveReason: null, leaveDecision: null };
    const common = { correctionReason: d.reason, decidedById: actor.id, decidedAt: new Date() };
    const saved = prior
      ? await tx.attendance.update({ where: { id: prior.id }, data: { ...data, ...common } })
      : await tx.attendance.create({ data: { userId: d.userId, day, ...data, ...common } });
    await audit({ userId: actor.id, action: "attendance.correct", entity: "Attendance", entityId: saved.id, metadata: { employeeUserId: d.userId, day: d.day, from: prior?.status ?? null, to: d.status, reason: d.reason } }, tx);
    return saved;
  });
  await notifyUser(d.userId, { kind: "attendance.corrected", title: `Your attendance for ${d.day} was set to ${STATUS_LABEL[d.status]}`, body: d.reason, link: "/portal" }, client);
  return row;
}

export interface MonthQuery { month?: string; userId?: string; status?: string }

/** One month of attendance for every employee: per-person totals plus the day-by-day records. */
export async function listMonth(actor: Actor, q: MonthQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "attendance.manage");
  const month = monthField.parse(q.month ?? todayPkt().slice(0, 7));
  const { from, to } = monthBounds(month);
  const status = (ATTENDANCE_STATUSES as readonly string[]).includes(q.status ?? "") ? (q.status as AttendanceStatus) : undefined;
  const employees = await client.employee.findMany({
    where: { userId: { not: null }, ...(q.userId ? { userId: q.userId } : {}) },
    orderBy: { name: "asc" },
    select: { userId: true, code: true, name: true, status: true },
  });
  const rows = await client.attendance.findMany({
    where: { day: { gte: from, lt: to }, ...(q.userId ? { userId: q.userId } : {}) },
    orderBy: [{ day: "desc" }],
    select: { id: true, userId: true, day: true, status: true, leaveReason: true, leaveDecision: true, correctionReason: true, checkInAt: true, checkOutAt: true },
  });
  const summary = employees.map((e) => {
    const mine = rows.filter((r) => r.userId === e.userId);
    return {
      userId: e.userId as string, code: e.code, name: e.name, active: e.status === "ACTIVE",
      present: mine.filter((r) => r.status === "PRESENT").length,
      absent: mine.filter((r) => r.status === "ABSENT").length,
      leave: mine.filter((r) => r.status === "LEAVE" && r.leaveDecision !== "PENDING").length,
      pending: mine.filter((r) => r.leaveDecision === "PENDING").length,
    };
  });
  const names = new Map(employees.map((e) => [e.userId, e]));
  const records = rows
    .filter((r) => (status ? r.status === status : true) && names.has(r.userId))
    .map((r) => ({ ...r, employeeName: names.get(r.userId)!.name, employeeCode: names.get(r.userId)!.code }));
  return { month, summary, records };
}

export async function exportMonthCsv(actor: Actor, month: string, client: PrismaClient = defaultDb) {
  const { records } = await listMonth(actor, { month }, client);
  return toCsv(
    ["Employee code", "Employee", "Date", "Status", "Check in (PKT)", "Check out (PKT)", "Hours worked", "Leave decision", "Reason", "Correction reason"],
    records.slice().reverse().map((r) => [r.employeeCode, r.employeeName, r.day.toISOString().slice(0, 10), STATUS_LABEL[r.status], r.checkInAt ? timePkt(r.checkInAt) : "", r.checkOutAt ? timePkt(r.checkOutAt) : "", workedText(r.checkInAt, r.checkOutAt) ?? "", r.leaveDecision ?? "", r.leaveReason ?? "", r.correctionReason ?? ""]),
  );
}
