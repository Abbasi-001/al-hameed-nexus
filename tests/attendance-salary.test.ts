import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { correctDay, decideLeave, exportMonthCsv, listMonth, markMyAttendance, myAttendance, pendingLeaves } from "@/server/attendance";
import { listSalary, mySalary, setSalaryPaid } from "@/server/salary";
import { dayToDate, recentMonths, todayPkt } from "@/lib/datetime";
import { ForbiddenError } from "@/lib/rbac";

type Admin = { id: string; role: "SUPER_ADMIN" };
type Emp = { id: string; role: "EMPLOYEE" };

let admin: Admin;
let admin2: Admin;

async function makeEmployee(): Promise<Emp> {
  const u = await makeUser("EMPLOYEE");
  const e = await createEmployee(admin, { name: uniq("Emp") }, db);
  await db.employee.update({ where: { id: e.id }, data: { userId: u.id } });
  return { id: u.id, role: "EMPLOYEE" };
}
const notices = (userId: string, kind: string) => db.notification.findMany({ where: { userId, kind } });
const today = () => todayPkt();

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  admin2 = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("attendance: employee side", () => {
  it("saves Present at once, one row per day, and lets the employee change their mind", async () => {
    const e = await makeEmployee();
    const a = await markMyAttendance(e, { status: "PRESENT" }, db);
    expect(a.status).toBe("PRESENT");
    const again = await markMyAttendance(e, { status: "PRESENT" }, db);
    expect(again.id).toBe(a.id);
    const b = await markMyAttendance(e, { status: "ABSENT" }, db);
    expect(b.id).toBe(a.id);
    expect(b.status).toBe("ABSENT");
    expect(await db.attendance.count({ where: { userId: e.id } })).toBe(1);
  });

  it("Leave needs a real reason (5 to 500 characters) and becomes a pending request that notifies admins", async () => {
    const e = await makeEmployee();
    await expect(markMyAttendance(e, { status: "LEAVE" }, db)).rejects.toThrow();
    await expect(markMyAttendance(e, { status: "LEAVE", reason: "abc" }, db)).rejects.toThrow();
    await expect(markMyAttendance(e, { status: "LEAVE", reason: "x".repeat(501) }, db)).rejects.toThrow();
    const before = await db.notification.count({ where: { kind: "leave.request", audience: "SUPER_ADMIN" } });
    const r = await markMyAttendance(e, { status: "LEAVE", reason: "Family wedding" }, db);
    expect(r).toMatchObject({ status: "LEAVE", leaveDecision: "PENDING", leaveReason: "Family wedding" });
    expect(await db.notification.count({ where: { kind: "leave.request", audience: "SUPER_ADMIN" } })).toBe(before + 1);
    // pending leave can still be withdrawn by choosing Present
    const back = await markMyAttendance(e, { status: "PRESENT" }, db);
    expect(back).toMatchObject({ status: "PRESENT", leaveDecision: null, leaveReason: null });
  });

  it("ignores a status or day the client tries to smuggle in, and refuses other roles and unlinked logins", async () => {
    const e = await makeEmployee();
    await expect(markMyAttendance(e, { status: "SICK" }, db)).rejects.toThrow();
    const r = await markMyAttendance(e, { status: "PRESENT", day: "2020-01-01", userId: "someone-else" }, db);
    expect(r.userId).toBe(e.id);
    expect(r.day.toISOString().slice(0, 10)).toBe(today());
    const client = { id: (await makeUser("CLIENT")).id, role: "CLIENT" as const };
    await expect(markMyAttendance(client, { status: "PRESENT" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(markMyAttendance(admin, { status: "PRESENT" }, db)).rejects.toThrow(/No active employee profile/); // admins have no attendance of their own
    const lonely = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" as const };
    await expect(markMyAttendance(lonely, { status: "PRESENT" }, db)).rejects.toThrow(/No active employee profile/);
  });

  it("an employee sees only their own history", async () => {
    const e1 = await makeEmployee();
    const e2 = await makeEmployee();
    await markMyAttendance(e1, { status: "PRESENT" }, db);
    await markMyAttendance(e2, { status: "ABSENT" }, db);
    const mine = await myAttendance(e1, db);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.status).toBe("PRESENT");
  });
});

describe("leave approval", () => {
  it("Approve keeps Leave, locks the day, notifies the employee and is audited", async () => {
    const e = await makeEmployee();
    const r = await markMyAttendance(e, { status: "LEAVE", reason: "Medical appointment" }, db);
    expect((await pendingLeaves(admin, db)).some((p) => p.id === r.id)).toBe(true);
    const done = await decideLeave(admin, r.id, { decision: "APPROVE" }, db);
    expect(done).toMatchObject({ status: "LEAVE", leaveDecision: "APPROVED", decidedById: admin.id });
    expect(done.decidedAt).toBeTruthy();
    expect((await notices(e.id, "leave.decision")).length).toBe(1);
    expect(await db.auditEvent.count({ where: { action: "leave.approve", entityId: r.id } })).toBe(1);
    await expect(markMyAttendance(e, { status: "PRESENT" }, db)).rejects.toThrow(/already decided/);
  });

  it("Reject turns the day into Absent", async () => {
    const e = await makeEmployee();
    const r = await markMyAttendance(e, { status: "LEAVE", reason: "Personal work" }, db);
    const done = await decideLeave(admin, r.id, { decision: "REJECT" }, db);
    expect(done).toMatchObject({ status: "ABSENT", leaveDecision: "REJECTED" });
    expect(await db.auditEvent.count({ where: { action: "leave.reject", entityId: r.id } })).toBe(1);
    await expect(markMyAttendance(e, { status: "PRESENT" }, db)).rejects.toThrow(/already decided/);
  });

  it("a request can only be decided once, even by two admins", async () => {
    const e = await makeEmployee();
    const r = await markMyAttendance(e, { status: "LEAVE", reason: "Travel to village" }, db);
    const results = await Promise.allSettled([decideLeave(admin, r.id, { decision: "APPROVE" }, db), decideLeave(admin2, r.id, { decision: "REJECT" }, db)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await notices(e.id, "leave.decision")).toHaveLength(1);
  });

  it("employees cannot decide, nobody decides their own request, and unknown ids are not found", async () => {
    const e = await makeEmployee();
    const r = await markMyAttendance(e, { status: "LEAVE", reason: "Need a day off" }, db);
    await expect(decideLeave(e, r.id, { decision: "APPROVE" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    const own = await db.attendance.create({ data: { userId: admin.id, day: dayToDate("2020-03-03"), status: "LEAVE", leaveReason: "Admin own leave", leaveDecision: "PENDING" } });
    await expect(decideLeave(admin, own.id, { decision: "APPROVE" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideLeave(admin, "nope", { decision: "APPROVE" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(decideLeave(admin, r.id, { decision: "MAYBE" }, db)).rejects.toThrow();
  });
});

describe("admin attendance", () => {
  it("corrects a past day with a mandatory reason, rejects future days, and locks the employee out", async () => {
    const e = await makeEmployee();
    const yesterday = new Date(dayToDate(today()).getTime() - 86_400_000).toISOString().slice(0, 10);
    await expect(correctDay(admin, { userId: e.id, day: yesterday, status: "PRESENT", reason: "" }, db)).rejects.toThrow();
    const row = await correctDay(admin, { userId: e.id, day: yesterday, status: "PRESENT", reason: "Gate register shows present" }, db);
    expect(row).toMatchObject({ status: "PRESENT", correctionReason: "Gate register shows present" });
    expect(await db.auditEvent.count({ where: { action: "attendance.correct", entityId: row.id } })).toBe(1);
    expect((await notices(e.id, "attendance.corrected")).length).toBe(1);
    await expect(correctDay(admin, { userId: e.id, day: "2999-01-01", status: "PRESENT", reason: "future day" }, db)).rejects.toThrow(/future/);
    await expect(correctDay(e, { userId: e.id, day: yesterday, status: "PRESENT", reason: "self service" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await markMyAttendance(e, { status: "PRESENT" }, db);
    await correctDay(admin, { userId: e.id, day: today(), status: "ABSENT", reason: "Left at noon without notice" }, db);
    await expect(markMyAttendance(e, { status: "PRESENT" }, db)).rejects.toThrow(/already decided/);
  });

  it("lists a month with per-employee totals, filters, and keeps at least two months of history", async () => {
    const e = await makeEmployee();
    const [thisMonth, lastMonth, twoAgo] = recentMonths(3) as [string, string, string];
    await db.attendance.createMany({
      data: [
        { userId: e.id, day: dayToDate(`${thisMonth}-01`), status: "PRESENT" },
        { userId: e.id, day: dayToDate(`${lastMonth}-10`), status: "PRESENT" },
        { userId: e.id, day: dayToDate(`${lastMonth}-11`), status: "ABSENT" },
        { userId: e.id, day: dayToDate(`${lastMonth}-12`), status: "LEAVE", leaveReason: "Approved earlier", leaveDecision: "APPROVED" },
        { userId: e.id, day: dayToDate(`${lastMonth}-13`), status: "LEAVE", leaveReason: "Still waiting", leaveDecision: "PENDING" },
        { userId: e.id, day: dayToDate(`${twoAgo}-05`), status: "PRESENT" },
      ],
    });
    const last = await listMonth(admin, { month: lastMonth, userId: e.id }, db);
    expect(last.summary[0]).toMatchObject({ present: 1, absent: 1, leave: 1, pending: 1 });
    expect(last.records).toHaveLength(4);
    const onlyAbsent = await listMonth(admin, { month: lastMonth, userId: e.id, status: "ABSENT" }, db);
    expect(onlyAbsent.records).toHaveLength(1);
    expect((await listMonth(admin, { month: twoAgo, userId: e.id }, db)).records).toHaveLength(1);
    expect((await listMonth(admin, { month: thisMonth, userId: e.id }, db)).records).toHaveLength(1);
    await expect(listMonth(admin, { month: "2026-13" }, db)).rejects.toThrow();
    await expect(listMonth(e, { month: thisMonth }, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("history can never be deleted (database rule), and the CSV export neutralises formulas", async () => {
    const e = await makeEmployee();
    const r = await markMyAttendance(e, { status: "LEAVE", reason: "=HYPERLINK(\"http://evil\")" }, db);
    await expect(db.attendance.delete({ where: { id: r.id } })).rejects.toThrow();
    await expect(db.attendance.deleteMany({ where: { id: r.id } })).rejects.toThrow();
    expect(await db.attendance.count({ where: { id: r.id } })).toBe(1);
    const csv = await exportMonthCsv(admin, today().slice(0, 7), db);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toMatch(/,=HYPERLINK/);
    await expect(exportMonthCsv(e, today().slice(0, 7), db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("salary paid tick", () => {
  const thisMonth = () => today().slice(0, 7);

  it("ticking saves who/when, notifies the employee once, and shows Paid in their own view", async () => {
    const e = await makeEmployee();
    const month = thisMonth();
    expect((await mySalary(e, 6, db))[0]).toMatchObject({ month, paid: false });
    const first = await setSalaryPaid(admin, { userId: e.id, month, paid: true }, db);
    expect(first.notified).toBe(true);
    const second = await setSalaryPaid(admin2, { userId: e.id, month, paid: true }, db);
    expect(second.notified).toBe(false);
    expect(await notices(e.id, "salary.paid")).toHaveLength(1);
    expect((await mySalary(e, 6, db))[0]).toMatchObject({ month, paid: true });
    const row = await db.salaryPayment.findUniqueOrThrow({ where: { userId_month: { userId: e.id, month } } });
    expect(row.paidById).toBe(admin.id);
    const listed = (await listSalary(admin, month, db)).rows.find((r) => r.userId === e.id);
    expect(listed?.paid).toBe(true);
    expect(await db.auditEvent.count({ where: { action: "salary.paid", entityId: row.id } })).toBe(1);
  });

  it("removing a tick needs a reason; ticking again afterwards notifies again", async () => {
    const e = await makeEmployee();
    const month = thisMonth();
    await setSalaryPaid(admin, { userId: e.id, month, paid: true }, db);
    await expect(setSalaryPaid(admin, { userId: e.id, month, paid: false }, db)).rejects.toThrow(/why/);
    await setSalaryPaid(admin, { userId: e.id, month, paid: false, reason: "Ticked the wrong person" }, db);
    expect((await mySalary(e, 6, db))[0]?.paid).toBe(false);
    expect((await listSalary(admin, month, db)).rows.find((r) => r.userId === e.id)?.paid).toBe(false);
    await setSalaryPaid(admin, { userId: e.id, month, paid: true }, db);
    expect(await notices(e.id, "salary.paid")).toHaveLength(2);
    expect(await db.auditEvent.count({ where: { action: "salary.unpaid" } })).toBeGreaterThan(0);
  });

  it("employees cannot tick or list, future months and unknown employees are refused, and an employee never sees someone else's status", async () => {
    const e1 = await makeEmployee();
    const e2 = await makeEmployee();
    const month = thisMonth();
    await expect(setSalaryPaid(e1, { userId: e1.id, month, paid: true }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listSalary(e1, month, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setSalaryPaid(admin, { userId: e1.id, month: "2999-01", paid: true }, db)).rejects.toThrow(/future/);
    await expect(setSalaryPaid(admin, { userId: "ghost", month, paid: true }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(setSalaryPaid(admin, { userId: e1.id, month: "2026-13", paid: true }, db)).rejects.toThrow();
    await setSalaryPaid(admin, { userId: e2.id, month, paid: true }, db);
    expect((await mySalary(e1, 6, db))[0]?.paid).toBe(false);
  });

  it("stores no money amount anywhere", async () => {
    const cols = await db.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'SalaryPayment'`;
    expect(cols.map((c) => c.column_name).filter((c) => /amount|salary|pay$|wage|rupee|pkr/i.test(c))).toEqual([]);
  });
});
