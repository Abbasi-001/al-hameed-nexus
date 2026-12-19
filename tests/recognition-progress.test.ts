import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { chooseEmployeeOfMonth, eligibleEmployees, latestWinner, recentWinners, winnerPhotoPath } from "@/server/recognition";
import { teamProgress, parseMetric } from "@/server/progress";
import { lineGeometry, niceStep } from "@/lib/linechart";
import { markMyAttendance } from "@/server/attendance";
import { ForbiddenError } from "@/lib/rbac";
import { recentMonths, todayPkt } from "@/lib/datetime";

type Emp = { id: string; role: "EMPLOYEE"; employeeId: string };
let admin: { id: string; role: "SUPER_ADMIN" };

async function makeEmployee(): Promise<Emp> {
  const u = await makeUser("EMPLOYEE");
  const e = await createEmployee(admin, { name: uniq("Emp") }, db);
  await db.employee.update({ where: { id: e.id }, data: { userId: u.id } });
  return { id: u.id, role: "EMPLOYEE", employeeId: e.id };
}
const thisMonth = () => todayPkt().slice(0, 7);

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("Employee of the Month", () => {
  it("an administrator picks a winner, the winner is told, and it is audited", async () => {
    const e = await makeEmployee();
    const month = recentMonths(8)[7]!;
    const w = await chooseEmployeeOfMonth(admin, { userId: e.id, month, note: "  Always on time  " }, db);
    expect(w.month).toBe(month);
    expect(w.note).toBe("Always on time");
    const notices = await db.notification.findMany({ where: { userId: e.id, kind: "recognition.chosen" } });
    expect(notices.length).toBe(1);
    expect(await db.auditEvent.count({ where: { userId: admin.id, action: "recognition.choose", entityId: (await db.employeeOfMonth.findUniqueOrThrow({ where: { month } })).id } })).toBe(1);
  });

  it("choosing the same month again replaces the winner (one row per month) and tells only the new winner", async () => {
    const a = await makeEmployee();
    const b = await makeEmployee();
    const month = recentMonths(9)[8]!;
    await chooseEmployeeOfMonth(admin, { userId: a.id, month }, db);
    await chooseEmployeeOfMonth(admin, { userId: a.id, month, note: "same person, new note" }, db); // no second notice
    await chooseEmployeeOfMonth(admin, { userId: b.id, month }, db);
    expect(await db.employeeOfMonth.count({ where: { month } })).toBe(1);
    expect((await db.employeeOfMonth.findUniqueOrThrow({ where: { month } })).userId).toBe(b.id);
    expect(await db.notification.count({ where: { userId: a.id, kind: "recognition.chosen" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: b.id, kind: "recognition.chosen" } })).toBe(1);
    expect(await db.auditEvent.count({ where: { action: "recognition.replace", userId: admin.id } })).toBeGreaterThan(0);
  });

  it("refuses bad input: future months, bad month text, non-employees, inactive logins", async () => {
    const e = await makeEmployee();
    const future = `${Number(thisMonth().slice(0, 4)) + 1}-01`;
    await expect(chooseEmployeeOfMonth(admin, { userId: e.id, month: future }, db)).rejects.toThrow(/future/);
    await expect(chooseEmployeeOfMonth(admin, { userId: e.id, month: "2026-13" }, db)).rejects.toThrow();
    await expect(chooseEmployeeOfMonth(admin, { userId: e.id, month: thisMonth(), note: "x".repeat(301) }, db)).rejects.toThrow();
    const other = await makeUser("CLIENT");
    await expect(chooseEmployeeOfMonth(admin, { userId: other.id, month: thisMonth() }, db)).rejects.toThrow(/active employee/);
    const gone = await makeEmployee();
    await db.user.update({ where: { id: gone.id }, data: { status: "SUSPENDED" } });
    await expect(chooseEmployeeOfMonth(admin, { userId: gone.id, month: thisMonth() }, db)).rejects.toThrow(/active employee/);
  });

  it("only administrators can choose; employees can see the winner, clients cannot", async () => {
    const e = await makeEmployee();
    await expect(chooseEmployeeOfMonth(e, { userId: e.id, month: thisMonth() }, db)).rejects.toBeInstanceOf(ForbiddenError); // not even for themselves
    await expect(eligibleEmployees(e, db)).rejects.toBeInstanceOf(ForbiddenError);
    const month = recentMonths(10)[9]!;
    await chooseEmployeeOfMonth(admin, { userId: e.id, month }, db);
    const seen = await latestWinner(e, db);
    expect(seen?.name).toBeTruthy();
    expect((await recentWinners(e, 12, db)).some((w) => w.month === month)).toBe(true);
    const client = { id: (await makeUser("CLIENT")).id, role: "CLIENT" as const };
    await expect(latestWinner(client, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(winnerPhotoPath(client, month, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("the picture is handed out only for a month that has a winner, and only with a valid month", async () => {
    const e = await makeEmployee();
    const month = recentMonths(11)[10]!;
    await chooseEmployeeOfMonth(admin, { userId: e.id, month }, db);
    expect(await winnerPhotoPath(admin, month, db)).toBeNull(); // no picture uploaded
    await db.user.update({ where: { id: e.id }, data: { avatarPath: "avatars/x.png" } });
    expect(await winnerPhotoPath(admin, month, db)).toBe("avatars/x.png");
    expect(await winnerPhotoPath(admin, "../etc/passwd", db)).toBeNull();
    expect(await winnerPhotoPath(admin, "2001-01", db)).toBeNull();
  });

  it("the database itself refuses a malformed month", async () => {
    const e = await makeEmployee();
    await expect(db.employeeOfMonth.create({ data: { month: "2026-99", userId: e.id, chosenById: admin.id } })).rejects.toThrow();
  });
});

describe("team progress (line graph data)", () => {
  it("counts per employee per month, oldest month first, zeros where nothing happened", async () => {
    const e = await makeEmployee();
    const e2 = await makeEmployee();
    await markMyAttendance(e, { status: "PRESENT" }, db);
    await db.task.create({ data: { title: "T1", assigneeId: e.employeeId, createdById: admin.id, status: "DONE", completedAt: new Date(), progressPct: 100 } });
    await db.task.create({ data: { title: "T2", assigneeId: e.employeeId, createdById: admin.id, status: "TODO" } }); // not done: not counted
    await db.worksheet.create({ data: { employeeId: e.employeeId, date: new Date(`${todayPkt()}T00:00:00.000Z`), hours: 8, summary: "work" } });

    const present = await teamProgress(admin, "present", 6, db);
    expect(present.months.length).toBe(6);
    expect(present.months[5]).toBe(thisMonth());
    expect(present.months).toEqual([...present.months].sort());
    const mine = present.series.find((s) => s.userId === e.id)!;
    const theirs = present.series.find((s) => s.userId === e2.id)!;
    expect(mine.values).toEqual([0, 0, 0, 0, 0, 1]);
    expect(theirs.values).toEqual([0, 0, 0, 0, 0, 0]);
    expect(mine.total).toBe(1);

    const tasks = await teamProgress(admin, "tasks", 6, db);
    expect(tasks.series.find((s) => s.userId === e.id)!.values[5]).toBe(1);
    const sheets = await teamProgress(admin, "worksheets", 6, db);
    expect(sheets.series.find((s) => s.userId === e.id)!.values[5]).toBe(1);
  });

  it("only administrators can read it, and an unknown metric falls back to tasks", async () => {
    const e = await makeEmployee();
    await expect(teamProgress(e, "tasks", 6, db)).rejects.toBeInstanceOf(ForbiddenError);
    expect(parseMetric("hack")).toBe("tasks");
    expect(parseMetric(undefined)).toBe("tasks");
    expect(parseMetric("present")).toBe("present");
  });
});

describe("line chart maths", () => {
  it("rounds the scale to friendly numbers", () => {
    expect(niceStep(1)).toBe(1);
    expect(niceStep(7)).toBe(2);
    expect(niceStep(22)).toBe(10);
    expect(niceStep(100)).toBe(50);
    expect(niceStep(0)).toBe(1);
  });

  it("puts bigger values higher (smaller y), spans the width and never produces NaN", () => {
    const g = lineGeometry([[0, 5, 10], [10, 0, 0]], 600, 300, { l: 40, r: 10, t: 10, b: 30 });
    expect(g.yMax).toBeGreaterThanOrEqual(10);
    expect(g.ys[0]![2]!).toBeLessThan(g.ys[0]![0]!);
    expect(g.xs[0]).toBe(40);
    expect(g.xs[2]).toBe(590);
    expect(g.lines.join(" ")).not.toMatch(/NaN|Infinity/);
  });

  it("handles no data, one month and bad numbers", () => {
    const empty = lineGeometry([[0, 0, 0]], 600, 300, { l: 40, r: 10, t: 10, b: 30 });
    expect(empty.yMax).toBeGreaterThanOrEqual(1);
    const one = lineGeometry([[3]], 600, 300, { l: 40, r: 10, t: 10, b: 30 });
    expect(one.xs[0]).toBe(315);
    const bad = lineGeometry([[Number.NaN, -4, Infinity, 2]], 600, 300, { l: 40, r: 10, t: 10, b: 30 });
    expect(bad.lines[0]).not.toMatch(/NaN|Infinity/);
  });
});
