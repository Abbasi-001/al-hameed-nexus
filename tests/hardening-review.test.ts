import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { csvCell } from "@/lib/csv";
import { readJsonBody } from "@/server/http";
import { createProject, assignEmployee } from "@/server/projects";
import { createEmployee } from "@/server/employees";
import { postSiteUpdate } from "@/server/site-updates";

describe("csv cells", () => {
  it("keeps negative numbers numeric but neutralises formulas, also after ; or tab", () => {
    expect(csvCell("-1500.00")).toBe("-1500.00");
    expect(csvCell("12.50")).toBe("12.50");
    expect(csvCell("=1+1")).toBe("\"'=1+1\"".replace(/^"|"$/g, "")); // starts with = -> apostrophe
    expect(csvCell("-cmd")).toBe("'-cmd");
    expect(csvCell('Ali;=HYPERLINK("x")')).toBe('"Ali;\'=HYPERLINK(""x"")"');
    expect(csvCell("a\t+1")).toBe("a\t'+1");
  });
});

describe("json body limit", () => {
  const req = (body: BodyInit, headers: Record<string, string> = {}) => new Request("http://x/y", { method: "POST", body, headers });
  it("parses small bodies and refuses oversized ones, declared or streamed", async () => {
    expect(await readJsonBody(req('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJsonBody(req("not json"))).toEqual({});
    await expect(readJsonBody(req("x".repeat(1_000_001)))).rejects.toMatchObject({ status: 413 });
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(600_000)); c.enqueue(new Uint8Array(600_000)); c.close(); } });
    await expect(readJsonBody(new Request("http://x/y", { method: "POST", body: stream, duplex: "half" } as RequestInit))).rejects.toMatchObject({ status: 413 });
  });
});

describe("site feed daily cap under concurrency", () => {
  let staff: { id: string; role: "EMPLOYEE" };
  let project: string;
  beforeAll(async () => {
    const admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" as const };
    staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
    project = (await createProject(admin, { name: uniq("Cap"), status: "ACTIVE" }, db)).id;
    const emp = (await createEmployee(admin, { name: uniq("Cap Emp") }, db)).id;
    await db.employee.update({ where: { id: emp }, data: { userId: staff.id } });
    await assignEmployee(admin, project, emp, null, db);
  });
  it("never exceeds 50 posts even with 60 parallel requests, and every post has an audit record", async () => {
    const results = await Promise.allSettled(Array.from({ length: 60 }, (_, i) => postSiteUpdate(staff, { projectId: project, body: `Parallel post ${i}` }, db)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(50);
    expect(await db.siteUpdate.count({ where: { authorId: staff.id } })).toBe(50);
    expect(await db.auditEvent.count({ where: { userId: staff.id, action: "site.post" } })).toBe(50);
  }, 60000);
});