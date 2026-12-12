import fs from "node:fs/promises";
import path from "node:path";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { BACKUP_NAME, BackupError, createBackup, listBackupFiles, verifyBackup } from "@/server/backup";

type Actor = { id: string; role: Role };

export function backupDir(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.NEXUS_BACKUP_DIR ?? "backups");
}

export function backupKeep(): number {
  const n = Number(process.env.NEXUS_BACKUP_KEEP ?? 14);
  return Number.isInteger(n) && n >= 1 ? n : 14;
}

/** Create an encrypted backup now (admin button or scheduled task). */
export async function runBackup(actor: Actor, client: PrismaClient = defaultDb, dir = backupDir()) {
  assertCan(actor.role, "backups.manage");
  try {
    const r = await createBackup({ client, outDir: dir, appVersion: process.env.npm_package_version ?? "unknown", keep: backupKeep() });
    await audit({ userId: actor.id, action: "backup.created", entity: "Backup", entityId: r.name, metadata: { bytes: r.bytes, sha256: r.sha256, tables: Object.keys(r.manifest.tables).length } }, client);
    return r;
  } catch (e) {
    await audit({ userId: actor.id, action: "backup.failed", entity: "Backup", result: "FAILED", metadata: { reason: e instanceof Error ? e.message : "unknown" } }, client);
    throw e;
  }
}

export async function listBackups(actor: Actor, dir = backupDir()) {
  assertCan(actor.role, "backups.manage");
  return listBackupFiles(dir);
}

export function ageHours(d: Date, now: number = Date.now()): number {
  return (now - d.getTime()) / 3_600_000;
}

/** Only names we generated ourselves are ever opened (no path input from the client). */
export function backupPath(name: string, dir = backupDir()): string {
  if (!BACKUP_NAME.test(name)) throw new BackupError("Invalid backup name");
  return path.join(dir, name);
}

export async function checkBackup(actor: Actor, name: string, client: PrismaClient = defaultDb, dir = backupDir()) {
  assertCan(actor.role, "backups.manage");
  const file = backupPath(name, dir);
  await fs.access(file).catch(() => { throw new BackupError("Backup not found"); });
  try {
    const m = await verifyBackup(file);
    await audit({ userId: actor.id, action: "backup.verified", entity: "Backup", entityId: name }, client);
    return { ok: true as const, createdAt: m.createdAt, tables: Object.keys(m.tables).length, rows: Object.values(m.tables).reduce((a, b) => a + b, 0), files: Object.keys(m.entries).filter((n) => n.startsWith("files/")).length };
  } catch (e) {
    await audit({ userId: actor.id, action: "backup.verify_failed", entity: "Backup", entityId: name, result: "FAILED" }, client);
    throw e;
  }
}

export async function recordBackupDownload(actor: Actor, name: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "backups.manage");
  await audit({ userId: actor.id, action: "backup.downloaded", entity: "Backup", entityId: name }, client);
}
