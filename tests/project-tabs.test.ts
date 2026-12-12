import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createProject } from "@/server/projects";
import { createEmployee } from "@/server/employees";
import { createMaterial, recordMovement } from "@/server/inventory";
import { hoursLabel, projectLabour, projectStock } from "@/server/project-tabs";

let admin: { id: string; role: "SUPER_ADMIN" };
let staff: { id: string; role: "EMPLOYEE" };
let p1: string;
let p2: string;
let empA: string;
let empB: string;

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
  p1 = (await createProject(admin, { name: uniq("Tab A"), status: "ACTIVE" }, db)).id;
  p2 = (await createProject(admin, { name: uniq("Tab B"), status: "ACTIVE" }, db)).id;
  empA = (await createEmployee(admin, { name: uniq("Mason") }, db)).id;
  empB = (await createEmployee(admin, { name: uniq("Helper") }, db)).id;
});

describe("project workspace tab data", () => {
  it("stock tab totals only this project's issues, exactly", async () => {
    const m = await createMaterial(admin, { name: uniq("Cement"), unit: "bag", reorderLevel: "1" }, db);
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "100" }, db);
    await recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "10.25", projectId: p1 }, db);
    await recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "4.5", projectId: p1 }, db);
    await recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "7", projectId: p2 }, db);
    const s = await projectStock(admin, p1, db);
    expect(s.totals).toHaveLength(1);
    expect(s.totals[0]).toMatchObject({ issuedMilli: 14750, movements: 2 });
    expect(s.recent).toHaveLength(2);
    expect((await projectStock(admin, "none", db)).totals).toEqual([]);
  });

  it("labour tab sums approved and waiting hours without float drift; ignores returned", async () => {
    const d = (n: number) => new Date(Date.UTC(2026, 5, n));
    const mk = (employeeId: string, n: number, hours: string, status: "APPROVED" | "SUBMITTED" | "RETURNED") =>
      db.worksheet.create({ data: { employeeId, date: d(n), projectId: p1, hours, summary: "work", status } });
    await mk(empA, 1, "7.10", "APPROVED");
    await mk(empA, 2, "0.20", "APPROVED");
    await mk(empA, 3, "5.00", "SUBMITTED");
    await mk(empA, 4, "9.00", "RETURNED");
    await mk(empB, 1, "3.33", "APPROVED");
    const l = await projectLabour(admin, p1, db);
    expect(l.approvedHundredths).toBe(1063);
    expect(hoursLabel(l.approvedHundredths)).toBe("10.63");
    expect(l.waitingHundredths).toBe(500);
    expect(l.people[0]!.days).toBe(3);
  });

  it("employees cannot read stock or labour tabs", async () => {
    await expect(projectStock(staff, p1, db)).rejects.toThrow();
    await expect(projectLabour(staff, p1, db)).rejects.toThrow();
  });
});