import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, STRONG, uniq } from "./helpers";
import { createClient } from "@/server/clients";
import { createProject } from "@/server/projects";
import { acceptInvitation, inviteClient } from "@/server/invitations";
import { clientPortalView } from "@/server/client-portal";
import { deleteDocument, openDocument, openSharedDocument, setDocumentShared, uploadDocument } from "@/server/documents";
import { ForbiddenError } from "@/lib/rbac";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let admin: { id: string; role: "SUPER_ADMIN" };
let dir: string;

async function clientWithLogin(name: string) {
  const c = await createClient(admin, { fullName: name, email: `${uniq("c")}@example.test` }, db);
  const inv = await inviteClient(admin, c.id, db);
  const u = await acceptInvitation({ token: inv.token, name, username: uniq("cl"), password: STRONG, confirmPassword: STRONG }, null, db);
  return { c, user: { id: u.id, role: "CLIENT" as const } };
}

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-cp-"));
  process.env.NEXUS_STORAGE_DIR = dir;
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});
afterAll(async () => {
  delete process.env.NEXUS_STORAGE_DIR;
  await fs.rm(dir, { recursive: true, force: true });
});

describe("client invitations", () => {
  it("creates a CLIENT login linked to the client record, single use", async () => {
    const a = await clientWithLogin("Client Alpha");
    const row = await db.client.findUniqueOrThrow({ where: { id: a.c.id } });
    expect(row.userId).toBe(a.user.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: a.user.id } })).role).toBe("CLIENT");
    await expect(inviteClient(admin, a.c.id, db)).rejects.toThrow(/already has a login/);
  });
  it("needs an email, and only administrators can invite", async () => {
    const noMail = await createClient(admin, { fullName: "No Mail Client" }, db);
    await expect(inviteClient(admin, noMail.id, db)).rejects.toThrow(/email/i);
    await expect(inviteClient({ id: "x", role: "EMPLOYEE" }, noMail.id, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(inviteClient({ id: "x", role: "CLIENT" }, noMail.id, db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("client sees only their own data, without money", () => {
  it("returns own projects and milestones only; no contract value, budget or other clients", async () => {
    const a = await clientWithLogin("Client Beta");
    const b = await clientWithLogin("Client Gamma");
    const pa = await createProject(admin, { name: uniq("Alpha villa"), clientId: a.c.id, contractValue: "9000000", budget: "7000000" }, db);
    const pb = await createProject(admin, { name: uniq("Gamma plaza"), clientId: b.c.id, contractValue: "5000000", budget: "4000000" }, db);
    const va = await clientPortalView(a.user, db);
    expect(va!.projects.map((p) => p.id)).toEqual([pa.id]);
    const raw = JSON.stringify(va);
    expect(raw).not.toContain(pb.id);
    expect(raw).not.toMatch(/contractValue|budget|9000000|7000000|managerName|journal/i);
  });
  it("an employee or an unlinked login gets nothing", async () => {
    expect(await clientPortalView({ id: "e1", role: "EMPLOYEE" }, db)).toBeNull();
    const orphan = await makeUser("CLIENT");
    expect(await clientPortalView({ id: orphan.id, role: "CLIENT" }, db)).toBeNull();
  });
});

describe("document sharing", () => {
  it("is private by default, shareable by an admin, and isolated per client", async () => {
    const a = await clientWithLogin("Client Delta");
    const b = await clientWithLogin("Client Epsilon");
    const proj = await createProject(admin, { name: uniq("Delta house"), clientId: a.c.id }, db);
    const doc = await uploadDocument(admin, PNG, "plan.png", { projectId: proj.id, category: "DRAWING" }, db);

    await expect(openSharedDocument(a.user, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" }); // not shared yet
    expect((await clientPortalView(a.user, db))!.projects[0]!.documents).toHaveLength(0);

    await setDocumentShared(admin, doc.id, true, db);
    expect((await openSharedDocument(a.user, doc.id, db)).bytes.length).toBe(PNG.length);
    expect((await clientPortalView(a.user, db))!.projects[0]!.documents).toHaveLength(1);
    await expect(openSharedDocument(b.user, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" }); // other client
    await expect(openSharedDocument({ id: "e1", role: "EMPLOYEE" }, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });

    await setDocumentShared(admin, doc.id, false, db);
    await expect(openSharedDocument(a.user, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });

    await setDocumentShared(admin, doc.id, true, db);
    await deleteDocument(admin, doc.id, db);
    await expect(openSharedDocument(a.user, doc.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" }); // soft-deleted
  });

  it("a client can never use admin document functions", async () => {
    const a = await clientWithLogin("Client Zeta");
    const doc = await uploadDocument(admin, PNG, "x.png", { clientId: a.c.id }, db);
    await expect(openDocument(a.user, doc.id, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setDocumentShared(a.user, doc.id, true, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteDocument(a.user, doc.id, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(uploadDocument(a.user, PNG, "evil.png", {}, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("cannot share an unlinked document, and the database enforces it too", async () => {
    const loose = await uploadDocument(admin, PNG, "loose.png", {}, db);
    await expect(setDocumentShared(admin, loose.id, true, db)).rejects.toThrow(/Link the document/);
    await expect(db.document.update({ where: { id: loose.id }, data: { sharedWithClient: true } })).rejects.toThrow();
    const noClient = await createProject(admin, { name: uniq("Internal") }, db);
    const d2 = await uploadDocument(admin, PNG, "internal.png", { projectId: noClient.id }, db);
    await expect(setDocumentShared(admin, d2.id, true, db)).rejects.toThrow(/Link the document/); // project without a client
  });
});
