/**
 * Command-line backup tool (used by Windows Task Scheduler and for disaster recovery).
 *
 *   npm run backup                          create an encrypted backup now (uses .env)
 *   npm run backup:verify -- <file.nxb>     decrypt + check every checksum, restore nothing
 *   npm run restore -- <file.nxb>           restore into a FRESH, EMPTY database (see docs/backup-restore.md)
 *
 * restore reads RESTORE_DATABASE_URL (never DATABASE_URL) and NEXUS_STORAGE_DIR, so the live database
 * can not be overwritten by accident.
 */
import path from "node:path";
import { createDb } from "@/lib/db";
import { createBackup, restoreBackup, verifyBackup } from "@/server/backup";
import { backupDir, backupKeep } from "@/server/backup-admin";

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "create") {
    const db = createDb();
    try {
      const r = await createBackup({ client: db, outDir: backupDir(), appVersion: process.env.npm_package_version ?? "unknown", keep: backupKeep() });
      console.log(`Backup created: ${r.file}\n  size   : ${(r.bytes / 1048576).toFixed(2)} MB\n  sha256 : ${r.sha256}\n  tables : ${Object.keys(r.manifest.tables).length}, rows: ${Object.values(r.manifest.tables).reduce((a, b) => a + b, 0)}`);
    } finally {
      await db.$disconnect();
    }
    return;
  }
  if (!arg) throw new Error("Give the backup file, e.g. npm run backup:verify -- D:\\AlHamidNexusData\\backups\\nexus-backup-20261212-120000.nxb");
  const file = path.resolve(arg);
  if (cmd === "verify") {
    const m = await verifyBackup(file);
    console.log(`OK. Backup from ${m.createdAt} (app ${m.appVersion}): ${Object.keys(m.tables).length} tables, ${Object.values(m.tables).reduce((a, b) => a + b, 0)} rows, ${Object.keys(m.entries).filter((n) => n.startsWith("files/")).length} files. All checksums match.`);
    return;
  }
  if (cmd === "restore") {
    const url = process.env.RESTORE_DATABASE_URL;
    if (!url) throw new Error("Set RESTORE_DATABASE_URL to the FRESH, EMPTY target database (migrations already applied).");
    if (url === process.env.DATABASE_URL) throw new Error("RESTORE_DATABASE_URL must not be the live DATABASE_URL.");
    const db = createDb(url);
    try {
      const r = await restoreBackup({ file, client: db });
      console.log(`Restored ${r.rows} rows and ${r.files} files from the backup made ${r.manifest.createdAt}.`);
    } finally {
      await db.$disconnect();
    }
    return;
  }
  throw new Error("Usage: backup.ts create | verify <file> | restore <file>");
}

main().catch((e) => {
  console.error(`FAILED: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
