import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { checkOutMyDay, correctDay, dayBoard, exportMonthCsv, listMonth, markMyAttendance, myAttendance } from "@/server/attendance";
import { ForbiddenError } from "@/lib/rbac";
import { timePkt, todayPkt, workedText } from "@/lib/datetime";

type Emp = { id: string; role: "EMPLOYEE" };
let admin: { id: string; role: "SUPER_ADMIN" };

async function makeEmployee(): Promise<Emp> {
  const u = await makeUser("EMPLOYEE");
  const e = await createEmployee(admin, { name: uniq("Emp") }, db);
  await db.employee.update({ where: { id: e.id }, data: { userId: u.id } });
  return { id: u.id, role: "EMPLOYEE" };
}

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("time helpers", () => {
  it("shows office (Pakistan, UTC+5) time and the worked duration", () => {
    expect(timePkt(new Date("2026-12-19T04:05:00Z"))).toBe("09:05");
    expect(timePkt(new Date("2026-12-19T19:30:00Z"))).toBe("00:30"); // midnight rolls over, never "24:30"
    expect(timePkt(null)).toBe("—");
    expect(workedText(new Date("2026-12-19T04:05:00Z"), new Date("2026-12-19T12:30:00Z"))).toBe("8h 25m");
    expect(workedText(new Date("2026-12-19T04:05:00Z"), null)).toBeNull();
    expect(workedText(new Date("2026-12-19T12:00:00Z"), new Date("2026-12-19T04:00:00Z"))).toBeNull();
  });
});

describe("check-in and check-out", () => {
  it("Present saves the check-in time once and tells the administrators", async () => {
    const e = await makeEmployee();
    const a = await markMyAttendance(e, { status: "PRESENT" }, db);
    expect(a.checkInAt).toBeInstanceOf(Date);
    expect(a.checkOutAt).toBeNull();
    const again = await markMyAttendance(e, { status: "PRESENT" }, db);
    expect(again.checkInAt?.getTime()).toBe(a.checkInAt?.getTime()); // pressing twice never moves the time
    const notes = await db.notification.findMany({ where: { kind: "attendance.in", audience: "SUPER_ADMIN" } });
    expect(notes.some((n) => /checked in at \d{2}:\d{2}/.test(n.title))).toBe(true);
    expect(notes.filter((n) => n.createdAt >= a.checkInAt!).length).toBe(1); // the second press added no second notice
  });

  it("Check out needs a check-in first, works once, and the time is never before the check-in", async () => {
    const e = await makeEmployee();
    await expect(checkOutMyDay(e, db)).rejects.toThrow(/Present first/);
    await markMyAttendance(e, { status: "ABSENT" }, db);
    await expect(checkOutMyDay(e, db)).rejects.toThrow(/Present first/);
    const inRow = await markMyAttendance(e, { status: "PRESENT" }, db);
    const out = await checkOutMyDay(e, db);
    expect(out.checkOutAt!.getTime()).toBeGreaterThanOrEqual(inRow.checkInAt!.getTime());
    await expect(checkOutMyDay(e, db)).rejects.toThrow(/already checked out/);
    expect(await db.auditEvent.count({ where: { userId: e.id, action: "attendance.checkout" } })).toBe(1);
  });

  it("only employees can check out, and a login with no employee profile cannot", async () => {
    const client = { id: (await makeUser("CLIENT")).id, role: "CLIENT" as const };
    await expect(checkOutMyDay(client, db)).rejects.toBeInstanceOf(ForbiddenError);
    const lone = await makeUser("EMPLOYEE");
    await expect(checkOutMyDay({ id: lone.id, role: "EMPLOYEE" }, db)).rejects.toThrow(/No active employee profile/);
  });

  it("changing back to Present after Absent starts a new check-in with no old check-out", async () => {
    const e = await makeEmployee();
    await markMyAttendance(e, { status: "PRESENT" }, db);
    await checkOutMyDay(e, db);
    await markMyAttendance(e, { status: "ABSENT" }, db);
    const back = await markMyAttendance(e, { status: "PRESENT" }, db);
    expect(back.checkOutAt).toBeNull();
    expect(back.checkInAt).toBeInstanceOf(Date);
  });

  it("an employee sees their own times, and an administrator sees all of them on the day board", async () => {
    const e = await makeEmployee();
    const e2 = await makeEmployee();
    await markMyAttendance(e, { status: "PRESENT" }, db);
    await checkOutMyDay(e, db);
    await markMyAttendance(e2, { status: "PRESENT" }, db);
    const mine = await myAttendance(e, db);
    expect(mine[0]!.checkInAt).toBeInstanceOf(Date);
    expect(mine[0]!.checkOutAt).toBeInstanceOf(Date);
    const board = await dayBoard(admin, todayPkt(), db);
    const row1 = board.find((b) => b.userId === e.id)!;
    const row2 = board.find((b) => b.userId === e2.id)!;
    expect(row1.row?.checkOutAt).toBeInstanceOf(Date);
    expect(row2.row?.checkInAt).toBeInstanceOf(Date);
    expect(row2.row?.checkOutAt).toBeNull();
    await expect(dayBoard(e as never, todayPkt(), db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("the month list and the CSV carry the times; an admin correction keeps them", async () => {
    const e = await makeEmployee();
    await markMyAttendance(e, { status: "PRESENT" }, db);
    await checkOutMyDay(e, db);
    const m = await listMonth(admin, { month: todayPkt().slice(0, 7), userId: e.id }, db);
    expect(m.records[0]!.checkInAt).toBeInstanceOf(Date);
    await correctDay(admin, { userId: e.id, day: todayPkt(), status: "PRESENT", reason: "Checked by the manager" }, db);
    const after = await db.attendance.findFirstOrThrow({ where: { userId: e.id } });
    expect(after.checkInAt).toBeInstanceOf(Date);
    const csv = await exportMonthCsv(admin, todayPkt().slice(0, 7), db);
    expect(csv).toContain("Check in (PKT)");
    expect(csv).toContain(timePkt(after.checkInAt));
  });
});
