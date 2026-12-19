import { Download } from "lucide-react";
import { requireUser } from "@/server/http";
import { ageHours, backupKeep, backupLocation, cloudBackups, listBackups } from "@/server/backup-admin";
import { BackupNowButton, VerifyBackupButton } from "@/components/backup-actions";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const mb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function BackupsPage() {
  const user = await requireUser("backups.manage");
  const files = await listBackups(user);
  const newest = files[0];
  const ageH = newest ? ageHours(newest.modified) : null;
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <header><h1 className="text-2xl font-semibold tracking-tight">Backups</h1><p className="text-sm text-muted">Encrypted (AES-256-GCM) copies of the whole database and all uploaded files.</p></header>

      {ageH === null ? (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-danger">No backup exists yet. Create one now, and schedule daily backups (see docs/backup-restore.md).</p>
      ) : ageH > 36 ? (
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Your newest backup is {Math.floor(ageH)} hours old. Check the scheduled task.</p>
      ) : <p className="rounded-xl bg-green-50 p-4 text-sm text-ok">Latest backup: {newest!.modified.toISOString().slice(0, 16).replace("T", " ")} UTC</p>}

      <section className="card space-y-3 p-5">
        <BackupNowButton />
        <p className="text-xs text-muted">Kept in: <code>{backupLocation()}</code> · the newest {backupKeep()} backups are kept. {cloudBackups() ? "Download a copy now and then and keep it on your own computer or a USB drive." : "Keep a second copy on another disk or machine; a backup on the same disk does not protect against disk failure or theft."}</p>
      </section>

      <section className="card overflow-x-auto">
        {files.length === 0 ? <div className="p-5"><Empty title="No backups yet" /></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">Backup</th><th scope="col" className="p-4">Size</th><th scope="col" className="relative p-4"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.name} className="border-b border-line last:border-0">
                  <td className="p-4"><div className="font-medium">{f.name}</div><div className="text-xs text-muted">{f.modified.toISOString().slice(0, 16).replace("T", " ")} UTC</div></td>
                  <td className="p-4 whitespace-nowrap text-muted">{mb(f.bytes)}</td>
                  <td className="p-4"><div className="flex items-center justify-end gap-2"><VerifyBackupButton name={f.name} /><a href={`/api/backups/${f.name}`} className="inline-flex h-8 items-center gap-1 rounded-xl px-3 text-xs hover:bg-bg-warm"><Download size={14} /> Download</a></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card p-5 text-sm text-muted">
        <h2 className="mb-2 font-semibold text-ink">Restoring</h2>
        <p>Restore is deliberately NOT a web button: it runs from the server command line into a fresh, empty database so it can never overwrite live data. Steps are in <code>docs/backup-restore.md</code>. Without <code>NEXUS_ENCRYPTION_KEY</code> a backup cannot be opened, so store that key safely and separately from the backups.</p>
      </section>
    </div>
  );
}
