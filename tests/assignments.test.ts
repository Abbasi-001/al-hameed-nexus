import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { assignEmployee, createProject, projectTeam, unassignEmployee } from "@/server/projects";
import { createEmployee, setEmployeeStatus } from "@/server/employees";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };
const emp = { id: "x1", role: "EMPLOYEE" as const };
let projectId: string;
let e1: string;
let e2: string;

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  projectId = (await createProject(admin, { name: uniq("Villa") }, db)).id;
  e1 = (await createEmployee(admin, { name: uniq("Asif") }, db)).id;
  e2 = (await createEmployee(admin, { name: uniq("Bilal") }, db)).id;
});

describe("project team assignments", () => {
  it("assigns an active employee and lists the team", async () => {
    await assignEmployee(admin, projectId, e1, "Site engineer", db);
    const { team, candidates } = await projectTeam(admin, projectId, db);
    expect(team.map((t) => t.employeeId)).toEqual([e1]);
    expect(team[0]!.role).toBe("Site engineer");
    expect(candidates.some((c) => c.id === e1)).toBe(false);
    expect(candidates.some((c) => c.id === e2)).toBe(true);
  });

  it("refuses duplicates, unknown ids and non-active employees", async () => {
    await expect(assignEmployee(admin, projectId, e1, null, db)).rejects.toThrow(/already assigned/);
    await expect(assignEmployee(admin, "nope", e2, null, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(assignEmployee(admin, projectId, "nope", null, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await setEmployeeStatus(admin, e2, "SUSPENDED", db);
    await expect(assignEmployee(admin, projectId, e2, null, db)).rejects.toThrow(/active/);
    await setEmployeeStatus(admin, e2, "ACTIVE", db);
  });

  it("unassign keeps history and allows re-assigning", async () => {
    await unassignEmployee(admin, projectId, e1, db);
    expect((await projectTeam(admin, projectId, db)).team).toHaveLength(0);
    await expect(unassignEmployee(admin, projectId, e1, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.projectAssignment.count({ where: { projectId, employeeId: e1 } })).toBe(1); // row kept
    await assignEmployee(admin, projectId, e1, "Foreman", db);
    const t = (await projectTeam(admin, projectId, db)).team;
    expect(t).toHaveLength(1);
    expect(t[0]!.endedAt).toBeNull();
    expect(await db.projectAssignment.count({ where: { projectId, employeeId: e1 } })).toBe(1); // still one row
  });

  it("is admin-only, audited, and the database refuses bad dates", async () => {
    await expect(assignEmployee(emp, projectId, e2, null, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(projectTeam(emp, projectId, db)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.auditEvent.count({ where: { action: "project.employee_assigned", entityId: projectId } })).toBeGreaterThanOrEqual(2);
    await expect(
      db.projectAssignment.updateMany({ where: { projectId, employeeId: e1 }, data: { endedAt: new Date(Date.now() - 86_400_000 * 365) } }),
    ).rejects.toThrow();
  });
});
