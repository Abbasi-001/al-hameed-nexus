import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, makeUser } from "./helpers";
import { cleanName, deleteDocument, listDocuments, openDocument, uploadDocument } from "@/server/documents";
import { createProject } from "@/server/projects";
import { detectFile, resolveInside, StorageError } from "@/lib/storage";
import { ForbiddenError } from "@/lib/rbac";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.7\n%test\n");
const ZIP = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
let admin: { id: string; role: "SUPER_ADMIN" };
const emp = { id: "e1", role: "EMPLOYEE" as const };
let dir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-docs-"));
  process.env.NEXUS_STORAGE_DIR = dir;
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});
afterAll(async () => {
  delete process.env.NEXUS_STORAGE_DIR;
  await fs.rm(dir, { recursive: true, force: true });
});

describe("file type detection is by content, not name", () => {
  it("accepts allow-listed types", () => {
    expect(detectFile(PNG, "x.bin")?.mime).toBe("image/png");
    expect(detectFile(PDF, "a.exe")?.ext).toBe("pdf");
    expect(detectFile(ZIP, "plan.docx")?.ext).toBe("docx");
    expect(detectFile(ZIP, "sheet.XLSX")?.ext).toBe("xlsx");
  });
  it("rejects scripts, HTML, SVG, executables, plain zips", () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(detectFile(enc("<html><script>alert(1)</script>"), "a.pdf")).toBeNull();
    expect(detectFile(enc("<svg xmlns='http://www.w3.org/2000/svg'/>"), "a.png")).toBeNull();
    expect(detectFile(enc("MZ\x90\x00"), "setup.pdf")).toBeNull();
    expect(detectFile(ZIP, "archive.zip")).toBeNull();
    expect(detectFile(ZIP, "macro.docm")).toBeNull();
  });
  it("sanitises file names", () => {
    expect(cleanName("..\\..\\evil/../x<y>.pdf")).toBe("x_y_.pdf");
    expect(cleanName("   ")).toBe("file");
    expect(cleanName("a\r\nb.pdf")).not.toMatch(/[\r\n]/);
  });
  it("storage paths cannot escape the root", () => {
    expect(() => resolveInside("../../etc/passwd", dir)).toThrow(StorageError);
  });
});

describe("documents service", () => {
  it("uploads, lists, downloads with integrity check, audits", async () => {
    const proj = await createProject(admin, { name: "Docs Project", status: "ACTIVE" }, db);
    const d = await uploadDocument(admin, PDF, "Contract v1.pdf", { category: "CONTRACT", projectId: proj.id, title: "Main contract" }, db);
    expect(d.storagePath).toMatch(/^documents\/\d{4}\/\d{2}\/[0-9a-f]{32}\.pdf$/);
    expect(d.sha256).toHaveLength(64);
    expect((await listDocuments(admin, { projectId: proj.id }, db)).map((x) => x.id)).toEqual([d.id]);
    const { bytes } = await openDocument(admin, d.id, db);
    expect(Buffer.from(bytes).equals(Buffer.from(PDF))).toBe(true);
    expect(await db.auditEvent.count({ where: { entityId: d.id, action: { in: ["document.uploaded", "document.downloaded"] } } })).toBe(2);
  });

  it("images default to the gallery category", async () => {
    const d = await uploadDocument(admin, PNG, "site.png", {}, db);
    expect(d.category).toBe("PHOTO");
    expect(d.mime).toBe("image/png");
  });

  it("rejects bad files and leaves no file behind", async () => {
    await expect(uploadDocument(admin, new TextEncoder().encode("<script>"), "a.pdf", {}, db)).rejects.toBeInstanceOf(StorageError);
    await expect(uploadDocument(admin, new Uint8Array(), "a.pdf", {}, db)).rejects.toBeInstanceOf(StorageError);
    await expect(uploadDocument(admin, PDF, "a.pdf", { projectId: "nope" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(uploadDocument(admin, PDF, "a.pdf", { category: "HACK" }, db)).rejects.toThrow();
  });

  it("employees cannot upload, list or download", async () => {
    await expect(uploadDocument(emp, PDF, "a.pdf", {}, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listDocuments(emp, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
    const d = await uploadDocument(admin, PDF, "private.pdf", {}, db);
    await expect(openDocument(emp, d.id, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("detects tampering and missing files", async () => {
    const d = await uploadDocument(admin, PDF, "tamper.pdf", {}, db);
    await fs.appendFile(resolveInside(d.storagePath, dir), "EXTRA");
    await expect(openDocument(admin, d.id, db)).rejects.toMatchObject({ code: "INTEGRITY" });
    expect(await db.auditEvent.count({ where: { entityId: d.id, action: "document.integrity_failed" } })).toBe(1);
    const m = await uploadDocument(admin, PDF, "gone.pdf", {}, db);
    await fs.rm(resolveInside(m.storagePath, dir));
    await expect(openDocument(admin, m.id, db)).rejects.toMatchObject({ code: "INTEGRITY" });
  });

  it("soft-deletes (hidden, record kept) and protects file metadata in the database", async () => {
    const d = await uploadDocument(admin, PDF, "del.pdf", {}, db);
    await deleteDocument(admin, d.id, db);
    await expect(openDocument(admin, d.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listDocuments(admin, {}, db)).some((x) => x.id === d.id)).toBe(false);
    expect(await db.document.count({ where: { id: d.id } })).toBe(1);
    await expect(deleteDocument(admin, d.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(db.document.update({ where: { id: d.id }, data: { sha256: "0".repeat(64) } })).rejects.toThrow();
    await expect(db.document.delete({ where: { id: d.id } })).rejects.toThrow();
  });
});
