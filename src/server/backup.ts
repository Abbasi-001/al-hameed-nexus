import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import type { PrismaClient } from "@/generated/prisma/client";
import { encryptionKey } from "@/lib/crypto";
import { resolveInside, storageRoot } from "@/lib/storage";

/**
 * Encrypted logical backup of the whole system: every database table + every private file.
 *
 *   file  = "NXBK1\0\0\0" | iv(12) | AES-256-GCM( gzip( records ) ) | tag(16)
 *   record = nameLen(u32) | name | size(u64) | bytes      (names: database/<Table>.json, files/<path>, manifest.json)
 *
 * The manifest carries a SHA-256 for every entry, the migration list and row counts, so a restore can prove
 * the backup is complete and untouched before it changes anything. Restore only ever targets an EMPTY database.
 */
export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

const MAGIC = Buffer.from("NXBK1\0\0\0", "latin1");
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + IV_LEN;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const BACKUP_NAME = /^nexus-backup-\d{8}-\d{6}\.nxb$/;

function backupKey(): Buffer {
  return Buffer.from(hkdfSync("sha256", encryptionKey(), Buffer.alloc(0), "nexus-backup-v1", 32));
}
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");

export interface Manifest {
  format: 1;
  createdAt: string;
  appVersion: string;
  migrations: string[];
  tables: Record<string, number>;
  entries: Record<string, string>;
}

async function listTables(client: PrismaClient): Promise<string[]> {
  const rows = await client.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name`;
  const names = rows.map((r) => r.t);
  for (const n of names) if (!IDENT.test(n)) throw new BackupError(`Unexpected table name: ${n}`);
  return names;
}

async function appliedMigrations(client: PrismaClient): Promise<string[]> {
  const rows = await client.$queryRaw<{ m: string }[]>`SELECT migration_name AS m FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`;
  return rows.map((r) => r.m);
}

async function* walk(dir: string, rel = ""): AsyncGenerator<{ rel: string; abs: string }> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(path.join(dir, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) yield* walk(dir, r);
    else if (e.isFile()) yield { rel: r, abs: path.join(dir, r) };
  }
}

function record(name: string, data: Buffer): Buffer[] {
  const n = Buffer.from(name, "utf8");
  const head = Buffer.alloc(4 + n.length + 8);
  head.writeUInt32BE(n.length, 0);
  n.copy(head, 4);
  head.writeBigUInt64BE(BigInt(data.length), 4 + n.length);
  return [head, data];
}

export interface BackupResult { file: string; name: string; bytes: number; sha256: string; manifest: Manifest }

export async function createBackup(o: { client: PrismaClient; outDir: string; storageDir?: string; appVersion?: string; now?: Date; keep?: number; extraFiles?: () => AsyncGenerator<{ rel: string; bytes: Buffer }> }): Promise<BackupResult> {
  const storageDir = path.resolve(o.storageDir ?? storageRoot());
  const outDir = path.resolve(o.outDir);
  if (outDir === storageDir || outDir.startsWith(storageDir + path.sep)) throw new BackupError("The backup folder must be OUTSIDE the file storage folder");
  const key = backupKey();
  await fs.mkdir(outDir, { recursive: true });

  const tables = await listTables(o.client);
  // One consistent snapshot of the whole database, even while people keep working.
  const snap = await o.client.$transaction(
    async (tx) => {
      const data: Record<string, string> = {};
      const counts: Record<string, number> = {};
      for (const t of tables) {
        data[t] = (await tx.$queryRawUnsafe<{ j: string }[]>(`SELECT coalesce(json_agg(x), '[]'::json)::text AS j FROM "${t}" x`))[0]?.j ?? "[]";
        counts[t] = Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t}"`))[0]?.n ?? 0);
      }
      return { data, counts, migrations: await appliedMigrations(tx as unknown as PrismaClient) };
    },
    { isolationLevel: "RepeatableRead", timeout: 10 * 60_000, maxWait: 15_000 },
  );

  const entries: Record<string, string> = {};
  async function* records(): AsyncGenerator<Buffer> {
    const emit = (name: string, data: Buffer) => {
      entries[name] = sha(data);
      return record(name, data);
    };
    for (const t of tables) yield* emit(`database/${t}.json`, Buffer.from(snap.data[t] ?? "[]", "utf8"));
    for await (const f of walk(storageDir)) yield* emit(`files/${f.rel}`, await fs.readFile(f.abs));
    if (o.extraFiles) for await (const f of o.extraFiles()) yield* emit(`files/${f.rel}`, f.bytes);
    const manifest: Manifest = { format: 1, createdAt: (o.now ?? new Date()).toISOString(), appVersion: o.appVersion ?? "unknown", migrations: snap.migrations, tables: snap.counts, entries: { ...entries } };
    yield* record("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));
  }

  const stamp = (o.now ?? new Date()).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const name = `nexus-backup-${stamp}.nxb`;
  const final = path.join(outDir, name);
  const tmp = `${final}.partial`;
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = new Transform({
    transform(chunk, _e, cb) {
      cb(null, cipher.update(chunk));
    },
    flush(cb) {
      this.push(cipher.final());
      this.push(cipher.getAuthTag());
      cb();
    },
  });
  try {
    await fs.writeFile(tmp, Buffer.concat([MAGIC, iv]), { flag: "wx" });
    await pipeline(Readable.from(records()), createGzip(), enc, createWriteStream(tmp, { flags: "a" }));
    await fs.rename(tmp, final);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
  const bytes = (await fs.stat(final)).size;
  const hash = createHash("sha256");
  await pipeline(createReadStream(final), async (src) => { for await (const c of src) hash.update(c); });
  const manifest: Manifest = { format: 1, createdAt: (o.now ?? new Date()).toISOString(), appVersion: o.appVersion ?? "unknown", migrations: snap.migrations, tables: snap.counts, entries };
  if (o.keep) await pruneBackups(outDir, o.keep);
  return { file: final, name, bytes, sha256: hash.digest("hex"), manifest };
}

/** Keeps the newest `keep` backups, deletes older ones. Only touches files that match our own naming pattern. */
export async function pruneBackups(dir: string, keep: number): Promise<string[]> {
  const names = (await fs.readdir(dir)).filter((n) => BACKUP_NAME.test(n)).sort().reverse();
  const old = names.slice(Math.max(keep, 1));
  for (const n of old) await fs.rm(path.join(dir, n), { force: true });
  return old;
}

export async function listBackupFiles(dir: string): Promise<{ name: string; bytes: number; modified: Date }[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const n of names.filter((x) => BACKUP_NAME.test(x))) {
    const st = await fs.stat(path.join(dir, n));
    out.push({ name: n, bytes: st.size, modified: st.mtime });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** Streaming parser for the decrypted record stream. Writes every entry into `staging` and hashes it on the way. */
class Extractor {
  private buf: Buffer = Buffer.alloc(0);
  private st: "len" | "name" | "size" | "data" = "len";
  private need = 4;
  private name = "";
  private remaining = 0n;
  private handle?: fs.FileHandle;
  private hash = createHash("sha256");
  readonly hashes: Record<string, string> = {};
  constructor(private staging: string) {}

  private async begin() {
    if (this.name in this.hashes) throw new BackupError(`Duplicate entry ${this.name}`);
    if (!(this.name === "manifest.json" || /^database\/[A-Za-z_][A-Za-z0-9_]*\.json$/.test(this.name) || this.name.startsWith("files/"))) throw new BackupError("Backup contains an unexpected entry");
    const target = resolveInside(this.name, this.staging); // path-traversal guard
    await fs.mkdir(path.dirname(target), { recursive: true });
    this.handle = await fs.open(target, "wx");
    this.hash = createHash("sha256");
  }
  private async end() {
    await this.handle?.close();
    this.handle = undefined;
    this.hashes[this.name] = this.hash.digest("hex");
  }

  async push(chunk: Buffer) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      if (this.st === "data") {
        if (this.remaining === 0n) {
          await this.end();
          this.st = "len";
          this.need = 4;
          continue;
        }
        if (this.buf.length === 0) return;
        const n = Number(this.remaining < BigInt(this.buf.length) ? this.remaining : BigInt(this.buf.length));
        const part = this.buf.subarray(0, n);
        await this.handle!.write(part);
        this.hash.update(part);
        this.buf = this.buf.subarray(n);
        this.remaining -= BigInt(n);
        continue;
      }
      if (this.buf.length < this.need) return;
      const head = this.buf.subarray(0, this.need);
      this.buf = this.buf.subarray(this.need);
      if (this.st === "len") {
        const len = head.readUInt32BE(0);
        if (len === 0 || len > 1024) throw new BackupError("Corrupt backup (bad entry name)");
        this.st = "name";
        this.need = len;
      } else if (this.st === "name") {
        this.name = head.toString("utf8");
        this.st = "size";
        this.need = 8;
      } else {
        this.remaining = head.readBigUInt64BE(0);
        await this.begin();
        this.st = "data";
      }
    }
  }
  finished(): boolean {
    return this.st === "len" && this.buf.length === 0 && this.need === 4;
  }
  async abort() {
    await this.handle?.close().catch(() => undefined);
  }
}

/** Decrypts + unpacks into `staging` and PROVES integrity (GCM tag, every SHA-256, entry list). Throws if anything is off. */
export async function extractBackup(file: string, staging: string): Promise<Manifest> {
  const st = await fs.stat(file).catch(() => null);
  if (!st || st.size < HEADER_LEN + TAG_LEN + 1) throw new BackupError("Not a valid backup file");
  const fh = await fs.open(file, "r");
  const header = Buffer.alloc(HEADER_LEN);
  const tag = Buffer.alloc(TAG_LEN);
  try {
    await fh.read(header, 0, HEADER_LEN, 0);
    await fh.read(tag, 0, TAG_LEN, st.size - TAG_LEN);
  } finally {
    await fh.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new BackupError("Not a NEXUS backup file");
  const decipher = createDecipheriv("aes-256-gcm", backupKey(), header.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  await fs.mkdir(staging, { recursive: true });
  const ex = new Extractor(staging);
  try {
    await pipeline(createReadStream(file, { start: HEADER_LEN, end: st.size - TAG_LEN - 1 }), decipher, createGunzip(), async (src: AsyncIterable<Buffer>) => {
      for await (const c of src) await ex.push(c);
    });
  } catch (e) {
    await ex.abort();
    if (e instanceof BackupError) throw e;
    throw new BackupError("Backup cannot be decrypted or is damaged (wrong key, or the file was changed)");
  }
  if (!ex.finished()) throw new BackupError("Backup is truncated");

  const manifest = JSON.parse(await fs.readFile(path.join(staging, "manifest.json"), "utf8")) as Manifest;
  if (manifest.format !== 1) throw new BackupError("Unsupported backup format");
  const have = Object.keys(ex.hashes).filter((n) => n !== "manifest.json").sort();
  const want = Object.keys(manifest.entries).sort();
  if (have.length !== want.length || have.some((n, i) => n !== want[i])) throw new BackupError("Backup contents do not match its manifest");
  for (const n of want) if (ex.hashes[n] !== manifest.entries[n]) throw new BackupError(`Checksum mismatch in ${n}`);
  return manifest;
}

async function withStaging<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-restore-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Decrypt and check a backup without touching any live data. */
export function verifyBackup(file: string): Promise<Manifest> {
  return withStaging((dir) => extractBackup(file, dir));
}

async function fkOrder(client: PrismaClient, tables: string[]): Promise<string[]> {
  const edges = await client.$queryRaw<{ child: string; parent: string }[]>`SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`;
  const strip = (s: string) => s.replace(/^"|"$/g, "").replace(/^public\./, "").replace(/^"|"$/g, "");
  const deps = new Map<string, Set<string>>(tables.map((t) => [t, new Set()]));
  for (const e of edges) {
    const c = strip(e.child), p = strip(e.parent);
    if (c !== p && deps.has(c) && deps.has(p)) deps.get(c)!.add(p);
  }
  const out: string[] = [];
  const left = new Set(tables);
  while (left.size) {
    const ready = [...left].filter((t) => [...deps.get(t)!].every((d) => !left.has(d))).sort();
    if (ready.length === 0) throw new BackupError("Circular table dependency; cannot order restore");
    for (const t of ready) {
      out.push(t);
      left.delete(t);
    }
  }
  return out;
}

/** Rules for NEW activity that would wrongly reject finished history while it is being reloaded (see restoreBackup). */
const RESTORE_RELAXED_TRIGGERS = [
  { table: "JournalEntry", trigger: "journal_reversal_requires_approval" }, // needs the ReversalRequest row, which loads after JournalEntry
  { table: "JournalEntry", trigger: "journal_closed_period_ins" }, // Company (with the closed-books date) loads before old entries
  { table: "ReversalRequest", trigger: "reversal_request_born_pending" }, // restored requests are already APPROVED/REJECTED
] as const;

export interface RestoreResult { manifest: Manifest; rows: number; files: number }

/**
 * Restore into an EMPTY database (same migrations applied) and an EMPTY/missing storage folder.
 * Nothing is overwritten: if the target holds any data, the restore refuses. All rows go in one transaction.
 */
export async function restoreBackup(o: { file: string; client: PrismaClient; storageDir?: string }): Promise<RestoreResult> {
  const storageDir = path.resolve(o.storageDir ?? storageRoot());
  return withStaging(async (staging) => {
    const manifest = await extractBackup(o.file, staging);
    const tables = await listTables(o.client);
    const missing = Object.keys(manifest.tables).filter((t) => !tables.includes(t));
    if (missing.length) throw new BackupError(`Target database is missing tables: ${missing.join(", ")}. Run the migrations of the same app version first.`);
    const mine = await appliedMigrations(o.client);
    if (JSON.stringify(mine) !== JSON.stringify(manifest.migrations)) throw new BackupError("Database schema version differs from the backup. Install the app version that created this backup, run migrations, then restore.");
    for (const t of tables) {
      const n = Number((await o.client.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t}"`))[0]?.n ?? 0);
      if (n > 0) throw new BackupError(`Target database is not empty (table ${t} has rows). Restore only into a fresh database.`);
    }
    if ((await fs.readdir(storageDir).catch(() => [])).length > 0) throw new BackupError("The target file storage folder is not empty.");

    const order = await fkOrder(o.client, Object.keys(manifest.tables));
    let rows = 0;
    await o.client.$transaction(
      async (tx) => {
        // The stock guard validates a running balance per INSERT; a restore loads finished history in one statement (and the
        // active flag is the FINAL state), so switch it off for this transaction only and verify the result afterwards.
        // Restoring loads FINISHED history in table order, not the order it was created in, so row-level rules that only make
        // sense for new activity are switched off for this one transaction (DDL is transactional: an error rolls it all back,
        // and each rule is switched back on before commit). Reversals are re-verified below.
        const relaxed = RESTORE_RELAXED_TRIGGERS.filter((g) => order.includes(g.table));
        for (const g of relaxed) await tx.$executeRawUnsafe(`ALTER TABLE "${g.table}" DISABLE TRIGGER ${g.trigger}`);
        const guardReversals = order.includes("JournalEntry") && order.includes("ReversalRequest");        const guardTables = order.includes("StockMovement");
        if (guardTables) await tx.$executeRawUnsafe(`ALTER TABLE "StockMovement" DISABLE TRIGGER stock_movement_guard`);
        for (const t of order) {
          const text = await fs.readFile(path.join(staging, "database", `${t}.json`), "utf8");
          if (text === "[]") continue;
          await tx.$executeRawUnsafe(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(NULL::"${t}", $1::json)`, text);
          rows += manifest.tables[t] ?? 0;
        }
        if (guardTables) {
          await tx.$executeRawUnsafe(`ALTER TABLE "StockMovement" ENABLE TRIGGER stock_movement_guard`);
          const bad = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM (SELECT 1 FROM "StockMovement" GROUP BY "materialId" HAVING SUM("delta") < 0) x`);
          if (Number(bad[0]?.n ?? 0) > 0) throw new BackupError("Backup is inconsistent: a material has negative stock. Nothing was restored.");
        }
        for (const g of relaxed) await tx.$executeRawUnsafe(`ALTER TABLE "${g.table}" ENABLE TRIGGER ${g.trigger}`);
        if (guardReversals) {
          const orphan = await tx.$queryRawUnsafe<{ n: bigint }[]>(
            `SELECT count(*) AS n FROM "JournalEntry" e WHERE e."reversesId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ReversalRequest" r JOIN "JournalEntry" o ON o."id" = r."entryId" WHERE r."entryId" = e."reversesId" AND r."status" = 'APPROVED' AND r."decidedById" = e."createdById" AND o."createdById" <> r."decidedById")`,
          );
          if (Number(orphan[0]?.n ?? 0) > 0) throw new BackupError("Backup is inconsistent: a reversal has no approved reversal request. Nothing was restored.");
        }
        // Keep auto-increment counters ahead of the restored data.
        const seqs = await tx.$queryRaw<{ t: string; c: string }[]>`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval(%'`;
        for (const s of seqs) {
          if (!IDENT.test(s.t) || !IDENT.test(s.c)) continue;
          await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${s.t}"', '${s.c}'), COALESCE((SELECT MAX("${s.c}") FROM "${s.t}"), 1), (SELECT MAX("${s.c}") FROM "${s.t}") IS NOT NULL)`);
        }
      },
      { timeout: 30 * 60_000, maxWait: 15_000 },
    );

    let files = 0;
    const filesRoot = path.join(staging, "files");
    for await (const f of walk(filesRoot)) {
      const dest = resolveInside(f.rel, storageDir);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(f.abs, dest);
      files++;
    }
    return { manifest, rows, files };
  });
}
