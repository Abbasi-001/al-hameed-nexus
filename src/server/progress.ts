import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { monthBounds, recentMonths, todayPkt } from "@/lib/datetime";

type Actor = { id: string; role: Role };

export const METRICS = {
  tasks: { label: "Tasks completed", unit: "tasks" },
  present: { label: "Days present", unit: "days" },
  worksheets: { label: "Daily worksheets submitted", unit: "sheets" },
} as const;
export type Metric = keyof typeof METRICS;
export const parseMetric = (v: string | undefined): Metric => (v && v in METRICS ? (v as Metric) : "tasks");

export interface ProgressSeries { userId: string; name: string; code: string; values: number[]; total: number }
export interface TeamProgress { metric: Metric; months: string[]; series: ProgressSeries[] }

const monthOfInstant = (d: Date) => todayPkt(d).slice(0, 7);
const monthOfDay = (d: Date) => d.toISOString().slice(0, 7);

/** Per-employee monthly counts for the last `count` months (oldest first), the data behind the admin line graph. */
export async function teamProgress(actor: Actor, metric: Metric = "tasks", count = 6, client: PrismaClient = defaultDb): Promise<TeamProgress> {
  assertCan(actor.role, "progress.view");
  const months = recentMonths(count).reverse();
  const from = monthBounds(months[0]!).from;
  const to = monthBounds(months[months.length - 1]!).to;
  const employees = await client.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, userId: true, code: true, name: true } });
  const index = new Map(months.map((m, i) => [m, i]));
  const rows = new Map(employees.map((e) => [e.id, new Array<number>(months.length).fill(0)]));
  const bump = (employeeId: string | null | undefined, month: string) => {
    const arr = employeeId ? rows.get(employeeId) : undefined;
    const i = index.get(month);
    if (arr && i !== undefined) arr[i] = (arr[i] ?? 0) + 1;
  };

  if (metric === "tasks") {
    // completedAt is a real instant: bucket it by office-time month, with a day of slack at both ends of the query.
    const slack = 24 * 3600 * 1000;
    const done = await client.task.findMany({ where: { status: "DONE", completedAt: { gte: new Date(from.getTime() - slack), lt: new Date(to.getTime() + slack) } }, select: { assigneeId: true, completedAt: true } });
    for (const t of done) if (t.completedAt) bump(t.assigneeId, monthOfInstant(t.completedAt));
  } else if (metric === "present") {
    const byUser = new Map(employees.filter((e) => e.userId).map((e) => [e.userId as string, e.id]));
    const days = await client.attendance.findMany({ where: { status: "PRESENT", day: { gte: from, lt: to } }, select: { userId: true, day: true } });
    for (const a of days) bump(byUser.get(a.userId), monthOfDay(a.day));
  } else {
    const sheets = await client.worksheet.findMany({ where: { date: { gte: from, lt: to } }, select: { employeeId: true, date: true } });
    for (const w of sheets) bump(w.employeeId, monthOfDay(w.date));
  }
  const series = employees.map((e) => {
    const values = rows.get(e.id)!;
    return { userId: e.userId ?? e.id, name: e.name, code: e.code, values, total: values.reduce((a, b) => a + b, 0) };
  });
  return { metric, months, series };
}
