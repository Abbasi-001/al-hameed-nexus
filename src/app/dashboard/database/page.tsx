import { databaseHealth } from "@/server/db-health";
import { requireUser } from "@/server/http";
import { Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DatabasePage() {
  await requireUser("database.manage");
  const { access, version, size, latencyMs, encoding, tables, migrations } = await databaseHealth();
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Database</h1>
        <p className="text-sm text-muted">Health and read-only overview. No SQL console is exposed to the browser.</p>
      </header>
      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Status" value="Connected" sub={`Query latency ${latencyMs} ms`} />
        <Stat label="PostgreSQL" value={version} />
        <Stat label="Database size" value={size} />
      </section>
      {!access.leastPrivilege && (
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
          The server connects to PostgreSQL as <b>{access.user}</b>, which owns the tables or is a superuser. Use a separate least-privilege app role so a compromised application cannot alter tables or switch off integrity triggers (see docs/database-roles.md).
        </p>
      )}
      {encoding !== "UTF8" && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-danger">
          Database encoding is <b>{encoding}</b>, not UTF8. Urdu text and special characters cannot be stored. Recreate the database with ENCODING &apos;UTF8&apos; (see the Windows installation guide).
        </p>
      )}
      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Migrations</h2>
        <ul className="space-y-1 text-sm">
          {migrations.map((m) => (
            <li key={m.migration_name} className="flex justify-between"><span>{m.migration_name}</span><span className={m.finished_at ? "text-ok" : "text-danger"}>{m.finished_at ? "applied" : "pending"}</span></li>
          ))}
        </ul>
      </section>
      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Tables</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {tables.map((t) => (<li key={t.name} className="flex justify-between"><span>{t.name}</span><span className="text-muted tabular-nums">{String(t.rows)}</span></li>))}
        </ul>
      </section>
      <p className="text-xs text-muted">Backups, restore and integrity verification are planned for Phase 15 and are not available yet.</p>
    </div>
  );
}
