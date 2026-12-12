# Backup & restore

## What a backup contains
One encrypted file `nexus-backup-YYYYMMDD-HHMMSS.nxb` with **every database table** (taken as one consistent snapshot while the system keeps running) and **every uploaded file** (documents, photos, logo). It is encrypted with AES-256-GCM using a key derived from `NEXUS_ENCRYPTION_KEY`. It carries a SHA-256 checksum of every item, so a restore proves the backup is complete and untouched before changing anything.

> **Without `NEXUS_ENCRYPTION_KEY` a backup cannot be opened.** Store the key safely and *separately* from the backups (e.g. printed and locked away, or a password manager). Never put it in the backup folder.

## Creating backups
* **Button:** Dashboard → Backups → *Back up now*.
* **Automatic (recommended):** open PowerShell **as Administrator** in the project folder:
  ```powershell
  powershell -File scripts/schedule-backup.ps1 -Time 02:00
  ```
  Runs `npm run backup` daily. The newest 14 backups are kept (`NEXUS_BACKUP_KEEP` changes this).
* **Folder:** `NEXUS_BACKUP_DIR` (must be outside `NEXUS_STORAGE_DIR`).
* **Second copy:** copy the backup folder to another disk or machine regularly (USB drive, NAS, cloud). A backup on the same disk does not survive disk failure, fire, theft or ransomware.

## Check a backup (no changes made)
Dashboard → Backups → *Verify*, or:
```powershell
npm run backup:verify -- D:\AlHamidNexusData\backups\nexus-backup-20261212-020000.nxb
```
**Do a restore drill on a spare machine at least once** — an untested backup is only a hope.

## Restoring (disaster recovery)
Restore is a command-line action on purpose. It only ever loads into a **fresh, empty** database and an **empty** file folder; it refuses otherwise, so it cannot overwrite live data.

1. Install NEXUS (same version that made the backup — see the version in the Backups list/`manifest`) and PostgreSQL; set `.env` with the **same `NEXUS_ENCRYPTION_KEY`**.
2. Create an empty UTF-8 database and apply the schema:
   ```powershell
   $env:DATABASE_URL = "postgresql://nexus:PASSWORD@127.0.0.1:5432/alhamid_nexus_restored"
   npx prisma migrate deploy
   ```
3. Restore (target is read from `RESTORE_DATABASE_URL`, never from `DATABASE_URL`):
   ```powershell
   $env:RESTORE_DATABASE_URL = "postgresql://nexus:PASSWORD@127.0.0.1:5432/alhamid_nexus_restored"
   $env:NEXUS_STORAGE_DIR = "D:\AlHamidNexusData\files"
   npm run restore -- D:\AlHamidNexusData\backups\nexus-backup-20261212-020000.nxb
   ```
4. Point `DATABASE_URL` at the restored database, start NEXUS, sign in, and check balances (Finance → Reports → Trial balance) and a few documents.

All rows are loaded in a single transaction: if anything fails, nothing is imported.

## Limits (honest notes)
* The database snapshot is built in memory; very large databases (many GB) need a streaming/`pg_dump` approach — plan for that if the audit log grows huge.
* Backups are not incremental; each one is a full copy.
* The system does not copy backups off-site by itself yet.
