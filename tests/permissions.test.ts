import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { acceptInvitation, inviteEmployee } from "@/server/invitations";
import { createProject } from "@/server/projects";
import { assignEmployee, unassignEmployee } from "@/server/projects";
import { submitWorksheet } from "@/server/tasks";
import { employeeGrants, hasGrant, myProjects, openOwnProjectFile, setEmployeeGrants, uploadProjectFile } from "@/server/employee-access";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const today = () => new Date().toISOString().slice(0, 10);

async function employee(name: string) {
  const emp = await createEmployee(admin, { name, email: `${uniq("e")}@example.test` }, db);
  const inv = await inviteEmployee(admin, emp.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("emp"), password: STRONG, confirmPassword: STRONG }, null, db);
  return { emp, user: { id: u.id, role: "EMPLOYEE" as const } };
}
const project = (name: string) => createProject(admin, { name, contractValue: "5000000", budget: "3000000" }, db);

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("per-employee permissions", () => {
  it("only whitelisted permissions can be granted; admin/finance keys are rejected", async () => {
    const a = await employee("Grant Test");
    await expect(setEmployeeGrants(admin, a.emp.id, ["finance.approve"], db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setEmployeeGrants(admin, a.emp.id, ["users.manage", "documents.upload.project"], db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setEmployeeGrants(admin, a.emp.id, "documents.upload.project", db)).rejects.toThrow();
    expect(await employeeGrants(admin, a.emp.id, db)).toEqual([]);
    await setEmployeeGrants(admin, a.emp.id, ["documents.upload.project"], db);
    expect(await employeeGrants(admin, a.emp.id, db)).toEqual(["documents.upload.project"]);
    expect(await hasGrant(a.user, "documents.upload.project", db)).toBe(true);
    await setEmployeeGrants(admin, a.emp.id, [], db);
    expect(await hasGrant(a.user, "documents.upload.project", db)).toBe(false); // revoked immediately
  });

  it("an employee cannot change anyone's permissions (including their own)", async () => {
    const a = await employee("Self Grant");
    await expect(setEmployeeGrants(a.user, a.emp.id, ["documents.upload.project"], db)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await hasGrant(a.user, "documents.upload.project", db)).toBe(false);
  });

  it("a permission change is audited with before/after", async () => {
    const a = await employee("Audited");
    await setEmployeeGrants(admin, a.emp.id, ["documents.upload.project"], db);
    const ev = await db.auditEvent.findFirst({ where: { action: "employee.permissions_changed", entityId: a.emp.id }, orderBy: { at: "desc" } });
    expect(JSON.stringify(ev?.metadata)).toContain("documents.upload.project");
  });
});

describe("employee sees and uses only assigned projects", () => {
  it("myProjects lists assigned projects without any money fields; unassigning removes it", async () => {
    const a = await employee("Assigned");
    const p = await project("Visible House");
    await project("Hidden House");
    expect(await myProjects(a.user, db)).toHaveLength(0);
    await assignEmployee(admin, p.id, a.emp.id, "Draftsman", db);
    const list = await myProjects(a.user, db);
    expect(list.map((x) => x.name)).toEqual(["Visible House"]);
    expect(JSON.stringify(list)).not.toMatch(/contractValue|budget|5000000|3000000/);
    await unassignEmployee(admin, p.id, a.emp.id, db);
    expect(await myProjects(a.user, db)).toHaveLength(0);
  });

  it("file upload needs BOTH the grant and an assignment; uploads are private to the uploader", async () => {
    const a = await employee("Uploader");
    const b = await employee("Colleague");
    const p = await project("Upload House");
    const other = await project("Unassigned House");
    await assignEmployee(admin, p.id, a.emp.id, null, db);
    await assignEmployee(admin, p.id, b.emp.id, null, db);

    await expect(uploadProjectFile(a.user, p.id, PNG, "x.png", db)).rejects.toBeInstanceOf(ForbiddenError); // assigned, no grant
    await setEmployeeGrants(admin, a.emp.id, ["documents.upload.project"], db);
    await setEmployeeGrants(admin, b.emp.id, ["documents.upload.project"], db);
    await expect(uploadProjectFile(a.user, other.id, PNG, "x.png", db)).rejects.toMatchObject({ code: "NOT_FOUND" }); // grant, not assigned

    const doc = await uploadProjectFile(a.user, p.id, PNG, "site.png", db);
    expect((await openOwnProjectFile(a.user, p.id, doc.id, db)).bytes.length).toBe(PNG.length);
    await expect(openOwnProjectFile(b.user, p.id, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" }); // colleague on same project
    expect((await myProjects(b.user, db))[0]!.documents).toHaveLength(0);
    // after being unassigned the file is no longer reachable by its uploader
    await unassignEmployee(admin, p.id, a.emp.id, db);
    await expect(openOwnProjectFile(a.user, p.id, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a worksheet may only reference an assigned project", async () => {
    const a = await employee("Sheet Worker");
    const mine = await project("Sheet House");
    const notMine = await project("Not My House");
    await assignEmployee(admin, mine.id, a.emp.id, null, db);
    await expect(submitWorksheet(a.user, { date: today(), hours: "8", summary: "Worked on drawings", projectId: notMine.id }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await submitWorksheet(a.user, { date: today(), hours: "8", summary: "Worked on drawings", projectId: mine.id }, db);
  });
});
