import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { del, get, list, put } from "@vercel/blob";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { BACKUP_NAME, BackupError, createBackup, listBackupFiles, verifyBackup } from "@/server/backup";

type Actor = { id: string; role: Role };

/**
 * On a normal server backups are files in a private folder on disk. On Vercel (no lasting disk) they go to the
 * PRIVATE Vercel Blob store under backups/, and the backup also takes in every stored file from the Blob store.
 */
export const cloudBackups = (): boolean => !!process.env.BLOB_READ_WRITE_TOKEN;
const CLOUD_PREFIX = "backups/";

export function backupDir(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.NEXUS_BACKUP_DIR ?? "backups");
}

/** What to show as "where backups are kept". */
export function backupLocation(): string {
  return cloudBackups() ? "Private cloud storage (Vercel Blob, backups/)" : backupDir();
}

export function backupKeep(): number {
  const n = Number(process.env.NEXUS_BACKUP_KEEP ?? 14);
  return Number.isInteger(n) && n >= 1 ? n : 14;
}

async function cloudBlobs(prefix: string) {
  const out: { pathname: string; size: number; uploadedAt: Date }[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs.map((b) => ({ pathname: b.pathname, size: b.size, uploadedAt: new Date(b.uploadedAt) })));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

async function readCloud(pathname: string): Promise<Buffer> {
  const r = await get(pathname, { access: "private", useCache: false });
  if (!r || r.statusCode !== 200) throw new BackupError("Backup not found");
  return Buffer.from(await new Response(r.stream).arrayBuffer());
}

/** Every stored file (documents, logos, pictures, chat files) except the backups themselves. */
async function* cloudStoredFiles(): AsyncGenerator<{ rel: string; bytes: Buffer }> {
  for (const b of await cloudBlobs("")) {
    if (b.pathname.startsWith(CLOUD_PREFIX)) continue;
    yield { rel: b.pathname, bytes: await readCloud(b.pathname) };
  }
}

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-backup-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function createCloudBackup(client: PrismaClient) {
  return withTempDir(async (dir) => {
    const r = await createBackup({ client, outDir: dir, storageDir: path.join(dir, "no-local-files"), appVersion: process.env.npm_package_version ?? "unknown", extraFiles: cloudStoredFiles });
    await put(`${CLOUD_PREFIX}${r.name}`, await fs.readFile(r.file), { access: "private", addRandomSuffix: false, allowOverwrite: false, contentType: "application/octet-stream" });
    const keep = backupKeep();
    const old = (await cloudBlobs(CLOUD_PREFIX)).filter((b) => BACKUP_NAME.test(b.pathname.slice(CLOUD_PREFIX.length))).sort((a, b) => b.pathname.localeCompare(a.pathname)).slice(keep);
    if (old.length) await del(old.map((b) => b.pathname));
    return r;
  });
}

/** Create an encrypted backup now (admin button or scheduled task). */
export async function runBackup(actor: Actor, client: PrismaClient = defaultDb, dir = backupDir()) {
  assertCan(actor.role, "backups.manage");
  try {
    const r = cloudBackups() ? await createCloudBackup(client) : await createBackup({ client, outDir: dir, appVersion: process.env.npm_package_version ?? "unknown", keep: backupKeep() });
    await audit({ userId: actor.id, action: "backup.created", entity: "Backup", entityId: r.name, metadata: { bytes: r.bytes, sha256: r.sha256, tables: Object.keys(r.manifest.tables).length } }, client);
    return r;
  } catch (e) {
    await audit({ userId: actor.id, action: "backup.failed", entity: "Backup", result: "FAILED", metadata: { reason: e instanceof Error ? e.message : "unknown" } }, client);
    throw e;
  }
}

export async function listBackups(actor: Actor, dir = backupDir()) {
  assertCan(actor.role, "backups.manage");
  if (!cloudBackups()) return listBackupFiles(dir);
  return (await cloudBlobs(CLOUD_PREFIX))
    .map((b) => ({ name: b.pathname.slice(CLOUD_PREFIX.length), bytes: b.size, modified: b.uploadedAt }))
    .filter((b) => BACKUP_NAME.test(b.name))
    .sort((a, b) => b.name.localeCompare(a.name));
}

export function ageHours(d: Date, now: number = Date.now()): number {
  return (now - d.getTime()) / 3_600_000;
}

/** Only names we generated ourselves are ever opened (no path input from the client). */
export function backupPath(name: string, dir = backupDir()): string {
  if (!BACKUP_NAME.test(name)) throw new BackupError("Invalid backup name");
  return path.join(dir, name);
}

/** The bytes of one backup, for the download route (disk or cloud). */
export async function readBackup(name: string, dir = backupDir()): Promise<Buffer> {
  if (!BACKUP_NAME.test(name)) throw new BackupError("Invalid backup name");
  if (cloudBackups()) return readCloud(`${CLOUD_PREFIX}${name}`);
  return fs.readFile(backupPath(name, dir)).catch(() => { throw new BackupError("Backup not found"); });
}

export async function checkBackup(actor: Actor, name: string, client: PrismaClient = defaultDb, dir = backupDir()) {
  assertCan(actor.role, "backups.manage");
  const verifyAt = async (file: string) => {
    try {
      const m = await verifyBackup(file);
      await audit({ userId: actor.id, action: "backup.verified", entity: "Backup", entityId: name }, client);
      return { ok: true as const, createdAt: m.createdAt, tables: Object.keys(m.tables).length, rows: Object.values(m.tables).reduce((a, b) => a + b, 0), files: Object.keys(m.entries).filter((n) => n.startsWith("files/")).length };
    } catch (e) {
      await audit({ userId: actor.id, action: "backup.verify_failed", entity: "Backup", entityId: name, result: "FAILED" }, client);
      throw e;
    }
  };
  if (cloudBackups()) {
    const bytes = await readBackup(name);
    return withTempDir(async (tmp) => { const f = path.join(tmp, name); await fs.writeFile(f, bytes); return verifyAt(f); });
  }
  const file = backupPath(name, dir);
  await fs.access(file).catch(() => { throw new BackupError("Backup not found"); });
  return verifyAt(file);
}

export async function recordBackupDownload(actor: Actor, name: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "backups.manage");
  await audit({ userId: actor.id, action: "backup.downloaded", entity: "Backup", entityId: name }, client);
}
