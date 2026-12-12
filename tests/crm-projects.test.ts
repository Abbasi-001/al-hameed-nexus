import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db, uniq } from "./helpers";
import { createClient, listClients, exportClientsCsv, addClientNote, getClient } from "@/server/clients";
import { addMilestone, approveMilestone, computeProgress, createProject, getProjectWorkspace, listProjects } from "@/server/projects";
import { createEmployee, listEmployees } from "@/server/employees";
import { onboardingState, setStepStatus } from "@/server/onboarding";
import { setCompanyLogo, updateCompany } from "@/server/company";
import { detectImage, resolveInside, saveImage, StorageError } from "@/lib/storage";
import { csvCell } from "@/lib/csv";
import { whatsappLink } from "@/lib/phone";
import { ForbiddenError } from "@/lib/rbac";

const admin = { id: "admin-1", role: "SUPER_ADMIN" as const };
const emp = { id: "emp-1", role: "EMPLOYEE" as const };
const cli = { id: "cli-1", role: "CLIENT" as const };

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("CRM", () => {
  it("creates sequential client ids and enforces permissions", async () => {
    const a = await createClient(admin, { fullName: "Ahmed Raza", phone: "0300-1234567" }, db);
    const b = await createClient(admin, { fullName: "Usman Ali", city: "Lahore" }, db);
    expect(Number(b.code.split("-")[1])).toBe(Number(a.code.split("-")[1]) + 1);
    await expect(createClient(emp, { fullName: "Hacker Employee" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listClients(cli, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("searches, filters, sorts and paginates on the server", async () => {
    const tag = uniq("zq");
    for (let i = 0; i < 5; i++) await createClient(admin, { fullName: `${tag} Client ${i}`, city: i % 2 ? "Faisalabad" : "Lahore" }, db);
    const r = await listClients(admin, { q: tag, sort: "fullName", dir: "asc", pageSize: 2, page: 2 }, db);
    expect(r.total).toBe(5);
    expect(r.pages).toBe(3);
    expect(r.items.map((c) => c.fullName)).toEqual([`${tag} Client 2`, `${tag} Client 3`]);
    // unknown sort key falls back safely; page size is capped
    expect((await listClients(admin, { sort: "passwordHash; DROP TABLE", pageSize: 9999 }, db)).pageSize).toBe(100);
  });

  it("rejects invalid input and stores notes as communication history", async () => {
    await expect(createClient(admin, { fullName: "X" }, db)).rejects.toThrow();
    await expect(createClient(admin, { fullName: "Valid Name", email: "not-an-email" }, db)).rejects.toThrow();
    const c = await createClient(admin, { fullName: "Note Taker" }, db);
    await addClientNote(admin, c.id, "Called about advance payment", db);
    expect((await getClient(admin, c.id, db))?.noteLog).toHaveLength(1);
  });

  it("exports CSV that cannot execute spreadsheet formulas", async () => {
    await createClient(admin, { fullName: "=HYPERLINK(\"http://evil\",\"x\")", company: "Plain, Co" }, db);
    const csv = await exportClientsCsv(admin, { q: "HYPERLINK" }, db);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('"Plain, Co"');
    expect(csvCell("+1+1")).toBe("'+1+1");
    await expect(exportClientsCsv(emp, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("builds WhatsApp links", () => {
    expect(whatsappLink("0300-8650288")).toBe("https://wa.me/923008650288");
    expect(whatsappLink("+92 300 8650288")).toBe("https://wa.me/923008650288");
    expect(whatsappLink("abc")).toBeNull();
    expect(whatsappLink(null)).toBeNull();
  });
});

describe("Projects", () => {
  it("derives progress from approved milestones, keeps history, never free-typed", async () => {
    const c = await createClient(admin, { fullName: "Project Owner" }, db);
    const p = await createProject(admin, { name: "10 Marla House", clientId: c.id, contractValue: "12500000", budget: "9000000", baselinePct: 30 }, db);
    expect(p.progressPct).toBe(30); // opening baseline recorded by admin

    const m1 = await addMilestone(admin, p.id, "Foundation", 1, db);
    await addMilestone(admin, p.id, "Grey structure", 3, db);
    expect((await db.project.findUniqueOrThrow({ where: { id: p.id } })).progressPct).toBe(0); // milestones now drive progress
    expect(await approveMilestone(admin, m1.id, db)).toBe(25);
    await expect(approveMilestone(admin, m1.id, db)).rejects.toMatchObject({ code: "STATE" });

    const ws = await getProjectWorkspace(admin, p.id, db);
    expect(ws?.project.history.map((h) => h.pct)).toContain(25);
    await expect(db.progressHistory.deleteMany({ where: { projectId: p.id } })).rejects.toThrow(); // append-only
    await expect(db.project.update({ where: { id: p.id }, data: { progressPct: 101 } })).rejects.toThrow(); // DB range check
  });

  it("computeProgress edge cases", () => {
    expect(computeProgress([], 40)).toBe(40);
    expect(computeProgress([{ weight: 1, status: "PLANNED" }], 40)).toBe(0);
    expect(computeProgress([{ weight: 1, status: "APPROVED" }, { weight: 2, status: "APPROVED" }], 0)).toBe(100);
  });

  it("validates money/dates and permissions; employees can view but not manage", async () => {
    await expect(createProject(admin, { name: "Bad", contractValue: "12.345" }, db)).rejects.toThrow();
    await expect(createProject(admin, { name: "Bad dates", startDate: "2026-05-01", expectedEnd: "2026-01-01" }, db)).rejects.toThrow();
    await expect(createProject(admin, { name: "Ghost client", clientId: "nope" }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createProject(emp, { name: "Employee project" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listProjects(emp, {}, db)).rejects.toBeInstanceOf(ForbiddenError); // projects carry contract value/budget: admin-only
    await expect(listProjects(cli, {}, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("reports financials from POSTED entries of that project only", async () => {
    const p = await createProject(admin, { name: "Finance Project", budget: "1000" }, db);
    const ws = await getProjectWorkspace(admin, p.id, db);
    expect(ws?.financials).toMatchObject({ income: "0.00", expense: "0.00", overBudget: false });
  });
});

describe("Onboarding, employees, company", () => {
  it("supports skip / resume / edit-later per step", async () => {
    expect((await onboardingState(db)).complete).toBe(false);
    await setStepStatus(admin, "company", "DONE", db);
    await setStepStatus(admin, "employees", "SKIPPED", db);
    const s = await onboardingState(db);
    expect(s.steps.find((x) => x.key === "employees")?.status).toBe("SKIPPED");
    await setStepStatus(admin, "employees", "PENDING", db); // resume later
    expect((await onboardingState(db)).steps.find((x) => x.key === "employees")?.status).toBe("PENDING");
    await expect(setStepStatus(admin, "bogus", "DONE", db)).rejects.toThrow();
    await expect(setStepStatus(emp, "company", "DONE", db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("records employees (not login accounts) and restricts access", async () => {
    const e = await createEmployee(admin, { name: "Ikram", position: "AutoCAD / 2D Drawings" }, db);
    expect(e.code).toMatch(/^EMP-\d{4}$/);
    expect((await listEmployees(admin, db)).some((x) => x.id === e.id)).toBe(true);
    await expect(listEmployees(emp, db)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.user.count({ where: { name: "Ikram" } })).toBe(0);
  });

  it("validates the company profile", async () => {
    const ok = await updateCompany(admin, { name: "Al-Hameed Construction", currency: "pkr", timeZone: "Asia/Karachi", financialYear: "07-01" }, db);
    expect(ok.currency).toBe("PKR");
    await expect(updateCompany(admin, { name: "X" }, db)).rejects.toThrow();
    await expect(updateCompany(admin, { name: "Valid", timeZone: "Mars/Base" }, db)).rejects.toThrow();
    await expect(updateCompany(emp, { name: "Valid Name" }, db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("private file storage", () => {
  it("accepts real images only, by signature (not extension)", async () => {
    expect(detectImage(PNG)).toBe("png");
    expect(detectImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(detectImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImage(new TextEncoder().encode("MZ\x90\x00 fake.exe renamed .png"))).toBeNull();
  });

  it("stores under the private root with random names, enforces size, blocks traversal", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-store-"));
    process.env.NEXUS_STORAGE_DIR = dir;
    const rel = await saveImage(PNG, "logos");
    expect(rel).toMatch(/^logos\/[0-9a-f]{32}\.png$/);
    expect(fs.existsSync(resolveInside(rel))).toBe(true);
    await expect(saveImage(new Uint8Array(3 * 1024 * 1024), "logos")).rejects.toBeInstanceOf(StorageError);
    expect(() => resolveInside("../../etc/passwd")).toThrow(StorageError);
    expect(() => resolveInside("logos/../../secret.txt")).toThrow(StorageError);

    const logo = await setCompanyLogo(admin, PNG, db);
    expect((await db.company.findUniqueOrThrow({ where: { id: 1 } })).logoPath).toBe(logo);
    await expect(setCompanyLogo(emp, PNG, db)).rejects.toBeInstanceOf(ForbiddenError);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
