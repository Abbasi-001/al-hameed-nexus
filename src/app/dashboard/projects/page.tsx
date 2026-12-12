import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/server/http";
import { listProjects } from "@/server/projects";
import { formatMoney, toMinor } from "@/lib/money";
import { Pager } from "@/components/pager";
import { Empty } from "@/components/ui";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

type SP = { q?: string; status?: string; page?: string };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("projects.view");
  const sp = await searchParams;
  const r = await listProjects(user, { q: sp.q, status: sp.status, page: Number(sp.page) || 1 });
  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Projects</h1><p className="text-sm text-muted">{r.total} project(s)</p></div>
        {can(user.role, "projects.manage") && <Link href="/dashboard/projects/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:bg-accent-ink"><Plus size={16} /> New project</Link>}
      </header>
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" aria-label="Search" defaultValue={sp.q} placeholder="Search name, ID, site…" className="h-10 min-w-64 flex-1 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent" />
        <select name="status" defaultValue={sp.status ?? ""} className="h-10 rounded-xl border border-line bg-white px-3 text-sm">
          <option value="">All statuses</option>{["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
        </select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>
      {r.items.length === 0 ? <div className="card p-5"><Empty title="No projects yet">Create a project to open its workspace.</Empty></div> : (
        <div className="grid gap-4 md:grid-cols-2">
          {r.items.map((p) => (
            <Link key={p.id} href={`/dashboard/projects/${p.id}`} className="card block p-5 transition hover:border-accent">
              <div className="flex items-start justify-between gap-3"><div><p className="text-xs text-muted">{p.code}</p><h2 className="font-semibold">{p.name}</h2><p className="text-sm text-muted">{p.client?.fullName ?? "No client"} · {p.siteLocation ?? "No site"}</p></div><span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs text-accent-ink">{p.status.replace("_", " ")}</span></div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent" style={{ width: `${p.progressPct}%` }} /></div>
              <div className="mt-2 flex justify-between text-xs text-muted"><span>{p.progressPct}% complete</span><span>{formatMoney(toMinor(p.contractValue.toString()))}</span></div>
            </Link>
          ))}
        </div>
      )}
      <Pager base="/dashboard/projects" params={{ q: sp.q, status: sp.status }} page={r.page} pages={r.pages} />
    </div>
  );
}
