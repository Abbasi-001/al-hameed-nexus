import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "@/lib/db";
import { db, ensureAccounts, makeUser, reverseVia } from "./helpers";
import { createBackup, extractBackup, pruneBackups, restoreBackup, verifyBackup } from "@/server/backup";
import { listBackups, runBackup } from "@/server/backup-admin";
import { recordQuickEntry } from "@/server/finance";
import { approveEntry } from "@/server/ledger";
import { createProject } from "@/server/projects";
import { createMaterial, recordMovement, updateMaterial } from "@/server/inventory";
import { uploadDocument } from "@/server/documents";
import { trialBalanceReport } from "@/server/reports";
import { ForbiddenError } from "@/lib/rbac";

const PDF = new TextEncoder().encode("%PDF-1.7\nbackup test\n");
let root: string;
let store: string;
let out: string;
let admin: { id: string; role: "SUPER_ADMIN" };
let checker: { id: string; role: "SUPER_ADMIN" };
let projectId: string;
let docId: string;

function urlFor(dbName: string) {
  const u = new URL(process.env.DATABASE_URL!);
  u.pathname = `/${dbName}`;
  return u.toString();
}
async function freshDatabase(name: string) {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();
  const url = urlFor(name);
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });
  return url;
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-bk-"));
  store = path.join(root, "files");
  out = path.join(root, "backups");
  process.env.NEXUS_STORAGE_DIR = store;
  await ensureAccounts();
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  checker = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  const p = await createProject(admin, { name: "Backup Project", contractValue: "1000000", budget: "500000", status: "ACTIVE" }, db);
  projectId = p.id;
  const { entry } = await recordQuickEntry(admin, { kind: "income", type: "ADVANCE", method: "BANK", amount: "250000.75", idempotencyKey: `bk-${Date.now()}-key`, date: "2026-01-10", description: "بیعانہ — advance", projectId }, db);
  await approveEntry(checker, entry.id, db);
  docId = (await uploadDocument(admin, PDF, "contract.pdf", { projectId }, db)).id;
  // Stock history of a material that was deactivated afterwards: the restore must still load it (guard disabled only inside the restore).
  const sand = await createMaterial(admin, { name: "Backup Sand", unit: "bag" }, db);
  await recordMovement(admin, { materialId: sand.id, kind: "RECEIVE", quantity: "10" }, db);
  await recordMovement(admin, { materialId: sand.id, kind: "ISSUE", quantity: "3", note: "site" }, db);
  await updateMaterial(admin, sand.id, { name: "Backup Sand", unit: "bag", active: "false" }, db);
});
afterAll(async () => {
  delete process.env.NEXUS_STORAGE_DIR;
  await fs.rm(root, { recursive: true, force: true });
});

describe("encrypted backup", () => {
  it("creates an encrypted file that does not leak plaintext", async () => {
    const r = await createBackup({ client: db, outDir: out, storageDir: store, appVersion: "test" });
    expect(r.name).toMatch(/^nexus-backup-\d{8}-\d{6}\.nxb$/);
    const raw = await fs.readFile(r.file);
    expect(raw.subarray(0, 5).toString()).toBe("NXBK1");
    expect(raw.includes(Buffer.from("Backup Project"))).toBe(false);
    expect(raw.includes(Buffer.from("%PDF-1.7"))).toBe(false);
    expect(Object.keys(r.manifest.tables)).toEqual(expect.arrayContaining(["JournalEntry", "Document", "User", "AuditEvent"]));
    const m = await verifyBackup(r.file);
    expect(m.tables["Project"]).toBeGreaterThan(0);
    expect(Object.keys(m.entries).some((n) => n.startsWith("files/documents/"))).toBe(true);
  });

  it("refuses a backup folder inside the file storage folder", async () => {
    await expect(createBackup({ client: db, outDir: path.join(store, "backups"), storageDir: store })).rejects.toThrow(/OUTSIDE/);
  });

  it("detects tampering, truncation, wrong key and non-backups", async () => {
    const r = await createBackup({ client: db, outDir: out, storageDir: store, now: new Date(Date.now() + 1000) });
    const raw = await fs.readFile(r.file);
    const flipped = Buffer.from(raw);
    const at = Math.floor(raw.length / 2);
    flipped.writeUInt8(raw.readUInt8(at) ^ 0xff, at);
    const f1 = path.join(root, "flipped.nxb");
    await fs.writeFile(f1, flipped);
    await expect(verifyBackup(f1)).rejects.toThrow(/damaged|decrypt/);

    const f2 = path.join(root, "trunc.nxb");
    await fs.writeFile(f2, raw.subarray(0, raw.length - 40));
    await expect(verifyBackup(f2)).rejects.toThrow();

    const f3 = path.join(root, "junk.nxb");
    await fs.writeFile(f3, Buffer.from("this is not a backup file at all, just text"));
    await expect(verifyBackup(f3)).rejects.toThrow();

    const saved = process.env.NEXUS_ENCRYPTION_KEY;
    process.env.NEXUS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    await expect(verifyBackup(r.file)).rejects.toThrow(/decrypt|damaged/);
    process.env.NEXUS_ENCRYPTION_KEY = saved;
    await expect(verifyBackup(r.file)).resolves.toBeTruthy();
  });

  it("extract never writes outside its staging folder", async () => {
    const r = await createBackup({ client: db, outDir: out, storageDir: store, now: new Date(Date.now() + 2000) });
    const staging = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-stg-"));
    await extractBackup(r.file, staging);
    expect((await fs.readdir(staging)).sort()).toEqual(["database", "files", "manifest.json"]);
    await fs.rm(staging, { recursive: true, force: true });
  });

  it("keeps only the newest N backups", async () => {
    const dir = path.join(root, "prune");
    await fs.mkdir(dir);
    for (const n of ["20260101-000000", "20260102-000000", "20260103-000000"]) await fs.writeFile(path.join(dir, `nexus-backup-${n}.nxb`), "x");
    await fs.writeFile(path.join(dir, "keep-me.txt"), "x");
    expect(await pruneBackups(dir, 2)).toEqual(["nexus-backup-20260101-000000.nxb"]);
    expect((await fs.readdir(dir)).sort()).toEqual(["keep-me.txt", "nexus-backup-20260102-000000.nxb", "nexus-backup-20260103-000000.nxb"]);
  });

  it("admin wrapper: only administrators, audited, listed", async () => {
    await expect(runBackup({ id: "e", role: "EMPLOYEE" }, db, out)).rejects.toBeInstanceOf(ForbiddenError);
    const r = await runBackup(admin, db, out);
    expect(await db.auditEvent.count({ where: { action: "backup.created", entityId: r.name } })).toBe(1);
    expect((await listBackups(admin, out)).some((b) => b.name === r.name)).toBe(true);
    await expect(listBackups({ id: "e", role: "EMPLOYEE" }, out)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("restore into a fresh database (disaster recovery drill)", () => {
  it("brings back every row, the ledger balance, Urdu text and the files", async () => {
    const backup = await createBackup({ client: db, outDir: out, storageDir: store, now: new Date(Date.now() + 3000) });

    const url = await freshDatabase("nexus_restore_a");
    const target = createDb(url);
    const newStore = path.join(root, "restored-files");
    try {
      const r = await restoreBackup({ file: backup.file, client: target, storageDir: newStore });
      expect(r.rows).toBe(Object.values(backup.manifest.tables).reduce((a, b) => a + b, 0));
      expect(r.files).toBeGreaterThan(0);

      // Other test files write to the live DB concurrently, so compare with the backup's own snapshot counts.
      for (const t of ["User", "Project", "JournalEntry", "JournalLine", "Document", "AuditEvent", "Material", "StockMovement"]) {
        const b = Number((await target.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t}"`))[0]!.n);
        expect(b).toBe(backup.manifest.tables[t]);
        expect(b).toBeGreaterThan(0);
      }
      expect((await trialBalanceReport(admin, target)).balanced).toBe(true);

      const e = await target.journalEntry.findFirstOrThrow({ where: { description: { contains: "بیعانہ" } }, include: { lines: true } });
      expect(e.status).toBe("POSTED");
      expect(e.lines.map((l) => l.debit.toString()).sort()).toContain("250000.75");

      const doc = await target.document.findUniqueOrThrow({ where: { id: docId } });
      const restoredFile = await fs.readFile(path.join(newStore, doc.storagePath));
      expect(Buffer.from(PDF).equals(restoredFile)).toBe(true);

      // Auto-increment counters continue after the restored data (audit log keeps working).
      const { audit } = await import("@/lib/audit");
      await audit({ action: "restore.smoke" }, target);
      expect(await target.auditEvent.count({ where: { action: "restore.smoke" } })).toBe(1);
      // Triggers came back too: the restored ledger is still immutable.
      await expect(target.journalLine.updateMany({ data: { debit: 1 } })).rejects.toThrow();
    } finally {
      await target.$disconnect();
    }
  }, 120_000);

  it("restores a ledger that contains an approved reversal (the reversal guard must not block the restore)", async () => {
    const maker = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" as const };
    const { entry } = await recordQuickEntry(maker, { kind: "income", type: "ADVANCE", method: "BANK", amount: "4321.00", idempotencyKey: `bk-rev-${Date.now()}-key`, date: "2026-01-11", description: "Reversal restore drill", projectId }, db);
    await approveEntry(checker, entry.id, db);
    const reversal = await reverseVia(entry.id, "Backup restore drill", db);
    const backup = await createBackup({ client: db, outDir: out, storageDir: store, now: new Date(Date.now() + 5000) });
    const url = await freshDatabase("nexus_restore_rev");
    const target = createDb(url);
    try {
      await restoreBackup({ file: backup.file, client: target, storageDir: path.join(root, "restored-rev") });
      const back = await target.journalEntry.findUniqueOrThrow({ where: { id: reversal.id } });
      expect(back.reversesId).toBe(entry.id);
      // Every rule that was relaxed during the restore is back on afterwards (tgenabled "O" = enabled).
      const trg = await target.$queryRawUnsafe<{ tgname: string; tgenabled: string }[]>(`SELECT tgname::text AS tgname, tgenabled::text AS tgenabled FROM pg_trigger WHERE tgname IN ('journal_reversal_requires_approval', 'journal_closed_period_ins', 'reversal_request_born_pending')`);
      expect(trg.map((x) => x.tgname).sort()).toEqual(["journal_closed_period_ins", "journal_reversal_requires_approval", "reversal_request_born_pending"]);
      expect(trg.every((x) => x.tgenabled === "O")).toBe(true);
      // and the restored request keeps its approved state
      expect((await target.reversalRequest.findFirstOrThrow({ where: { entryId: entry.id } })).status).toBe("APPROVED");
    } finally {
      await target.$disconnect();
    }
  }, 120_000);
  it("refuses to restore over existing data or into a non-empty storage folder", async () => {
    const backup = await createBackup({ client: db, outDir: out, storageDir: store, now: new Date(Date.now() + 4000) });
    await expect(restoreBackup({ file: backup.file, client: db, storageDir: path.join(root, "x1") })).rejects.toThrow(/not empty/);

    const url = await freshDatabase("nexus_restore_b");
    const target = createDb(url);
    try {
      const busy = path.join(root, "busy");
      await fs.mkdir(busy);
      await fs.writeFile(path.join(busy, "existing.txt"), "keep");
      await expect(restoreBackup({ file: backup.file, client: target, storageDir: busy })).rejects.toThrow(/storage folder is not empty/);
      expect(await target.user.count()).toBe(0); // nothing was imported
    } finally {
      await target.$disconnect();
    }
  }, 120_000);

  it("refuses when the database schema version differs", async () => {
    const backup = await createBackup({ client: db, outDir: out, storageDir: store, now: new Date(Date.now() + 5000) });
    const url = await freshDatabase("nexus_restore_c");
    const target = createDb(url);
    try {
      await target.$executeRawUnsafe(`DELETE FROM "_prisma_migrations" WHERE migration_name = (SELECT max(migration_name) FROM "_prisma_migrations")`);
      await expect(restoreBackup({ file: backup.file, client: target, storageDir: path.join(root, "x2") })).rejects.toThrow(/schema version/);
    } finally {
      await target.$disconnect();
    }
  }, 120_000);
});
