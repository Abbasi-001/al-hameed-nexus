import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createProject, assignEmployee, unassignEmployee } from "@/server/projects";
import { createEmployee } from "@/server/employees";
import { listFeed, myUpdates, postableProjects, postSiteUpdate } from "@/server/site-updates";

let admin: { id: string; role: "SUPER_ADMIN" };
let staff: { id: string; role: "EMPLOYEE" };
let other: { id: string; role: "EMPLOYEE" };
let client: { id: string; role: "CLIENT" };
let assigned: string;
let unassigned: string;
let empId: string;

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
  other = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
  client = { id: (await makeUser("CLIENT")).id, role: "CLIENT" };
  assigned = (await createProject(admin, { name: uniq("Site A"), status: "ACTIVE" }, db)).id;
  unassigned = (await createProject(admin, { name: uniq("Site B"), status: "ACTIVE" }, db)).id;
  empId = (await createEmployee(admin, { name: uniq("Foreman") }, db)).id;
  await db.employee.update({ where: { id: empId }, data: { userId: staff.id } });
  const e2 = (await createEmployee(admin, { name: uniq("Other") }, db)).id;
  await db.employee.update({ where: { id: e2 }, data: { userId: other.id } });
  await assignEmployee(admin, assigned, empId, null, db);
});

describe("site activity feed", () => {
  it("employee posts only to an assigned project; unassigned looks like not found", async () => {
    const u = await postSiteUpdate(staff, { projectId: assigned, kind: "PROGRESS", body: "Slab shuttering finished" }, db);
    expect(u.authorId).toBe(staff.id);
    await expect(postSiteUpdate(staff, { projectId: unassigned, body: "Should not work" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(postSiteUpdate(staff, { projectId: "no-such", body: "Should not work" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await postableProjects(staff, db)).map((p) => p.id)).toEqual([assigned]);
  });

  it("clients cannot post or read; employees cannot read the whole feed", async () => {
    await expect(postSiteUpdate(client, { projectId: assigned, body: "hello there" }, db)).rejects.toThrow();
    await expect(listFeed(staff, {}, db)).rejects.toThrow();
    await expect(listFeed(client, {}, db)).rejects.toThrow();
    await expect(myUpdates(client, 5, db)).rejects.toThrow();
  });

  it("employees see only their own posts; admin sees everything with filters", async () => {
    await postSiteUpdate(admin, { projectId: unassigned, kind: "ISSUE", body: "Cement delivery delayed by two days" }, db);
    const mine = await myUpdates(staff, 50, db);
    expect(mine.every((m) => m.body !== "Cement delivery delayed by two days")).toBe(true);
    expect(await myUpdates(other, 50, db)).toHaveLength(0);
    const feed = await listFeed(admin, { projectId: unassigned, kind: "ISSUE" }, db);
    expect(feed.map((f) => f.body)).toContain("Cement delivery delayed by two days");
    expect(feed.every((f) => f.project.id === unassigned && f.kind === "ISSUE")).toBe(true);
  });

  it("an ended assignment stops posting; closed projects take no updates", async () => {
    await unassignEmployee(admin, assigned, empId, db);
    await expect(postSiteUpdate(staff, { projectId: assigned, body: "After assignment ended" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await assignEmployee(admin, assigned, empId, null, db).catch(() => undefined);
    const done = await createProject(admin, { name: uniq("Finished"), status: "COMPLETED" }, db);
    await expect(postSiteUpdate(admin, { projectId: done.id, body: "Late note for closed job" }, db)).rejects.toThrow(/closed/i);
  });

  it("validates input and records a retried request once; a reused id with other content is refused", async () => {
    await expect(postSiteUpdate(admin, { projectId: unassigned, body: "  " }, db)).rejects.toThrow();
    await expect(postSiteUpdate(admin, { projectId: unassigned, body: "x".repeat(2001) }, db)).rejects.toThrow();
    await expect(postSiteUpdate(admin, { projectId: unassigned, kind: "BOGUS", body: "valid body text" }, db)).rejects.toThrow();
    const a = await postSiteUpdate(admin, { projectId: unassigned, body: "Retry safe note", requestId: "site-req-0001" }, db);
    const b = await postSiteUpdate(admin, { projectId: unassigned, body: "Retry safe note", requestId: "site-req-0001" }, db);
    expect(b.id).toBe(a.id);
    await expect(postSiteUpdate(admin, { projectId: unassigned, body: "Different text", requestId: "site-req-0001" }, db)).rejects.toThrow(/different update/i);
  });

  it("the feed is append-only in the database", async () => {
    const u = await postSiteUpdate(admin, { projectId: unassigned, body: "Tamper target note" }, db);
    await expect(db.$executeRawUnsafe(`UPDATE "SiteUpdate" SET "body" = 'changed' WHERE "id" = '${u.id}'`)).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`DELETE FROM "SiteUpdate" WHERE "id" = '${u.id}'`)).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`TRUNCATE "SiteUpdate"`)).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`INSERT INTO "SiteUpdate" ("id","projectId","authorId","body") VALUES ('x1','${unassigned}','${admin.id}','   ')`)).rejects.toThrow();
  });
});