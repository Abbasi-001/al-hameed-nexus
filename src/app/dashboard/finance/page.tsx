import Link from "next/link";
import { BarChart3, Plus } from "lucide-react";
import { requireUser } from "@/server/http";
import { listEntries } from "@/server/finance";
import { accountBalances } from "@/server/reports";
import { db } from "@/lib/db";
import { can } from "@/lib/rbac";
import { formatMoney } from "@/lib/money";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { Empty, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = { status?: string; projectId?: string; from?: string; to?: string; q?: string; page?: string };

export default async function FinancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("finance.view");
  const sp = await searchParams;
  const [list, balances, projects, pending] = await Promise.all([
    listEntries(user, { status: sp.status, projectId: sp.projectId, from: sp.from, to: sp.to, q: sp.q, page: Number(sp.page) || 1 }),
    accountBalances(user),
    db.project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" }, take: 500 }),
    db.journalEntry.count({ where: { status: "PENDING_APPROVAL" } }),
  ]);
  const cash = balances.find((b) => b.code === "1000")?.net ?? 0n;
  const bank = balances.find((b) => b.code === "1010")?.net ?? 0n;
  const input = "h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent";

  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Finance</h1><p className="text-sm text-muted">Double-entry ledger. Only approved entries count.</p></div>
        <div className="flex gap-2">
          <Link href="/dashboard/finance/reports" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm"><BarChart3 size={16} /> Reports</Link>
          {can(user.role, "finance.enter") && <Link href="/dashboard/finance/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:bg-accent-ink"><Plus size={16} /> New entry</Link>}
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Cash in hand" value={formatMoney(cash)} />
        <Stat label="Bank balance" value={formatMoney(bank)} />
        <Stat label="Pending approval" value={String(pending)} sub={pending ? "Review below (filter: Pending)" : "Nothing waiting"} />
      </section>

      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" aria-label="Search entries" defaultValue={sp.q} placeholder="Search description or TX-ID…" className={`${input} min-w-56 flex-1`} />
        <select name="status" aria-label="Filter by status" defaultValue={sp.status ?? ""} className={input}><option value="">All statuses</option><option value="PENDING_APPROVAL">Pending</option><option value="POSTED">Posted</option><option value="REJECTED">Rejected</option></select>
        <select name="projectId" aria-label="Filter by project" defaultValue={sp.projectId ?? ""} className={input}><option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select>
        <input name="from" type="date" defaultValue={sp.from} className={input} aria-label="From date" />
        <input name="to" type="date" defaultValue={sp.to} className={input} aria-label="To date" />
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>

      <section className="card overflow-x-auto">
        {list.items.length === 0 ? <div className="p-5"><Empty title="No transactions found">Use “New entry” to record income, an expense or a transfer.</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">Date</th><th scope="col" className="p-4">ID</th><th scope="col" className="p-4">Description</th><th scope="col" className="p-4">Project</th><th scope="col" className="p-4 text-right">Amount</th><th scope="col" className="p-4">Status</th></tr></thead>
            <tbody>
              {list.items.map((e) => (
                <tr key={e.id} className="border-b border-line last:border-0 hover:bg-bg-warm/60">
                  <td className="p-4 whitespace-nowrap text-muted">{e.date.toISOString().slice(0, 10)}</td>
                  <td className="p-4 whitespace-nowrap"><Link className="font-medium hover:text-accent-ink" href={`/dashboard/finance/${e.id}`}>{e.txId}</Link></td>
                  <td className="p-4"><div>{e.description}</div><div className="text-xs text-muted">{[e.category, e.paymentMethod].filter(Boolean).join(" · ")}</div></td>
                  <td className="p-4 text-muted">{e.project?.code ?? "—"}</td>
                  <td className="p-4 text-right tabular-nums">{formatMoney(e.total)}</td>
                  <td className="p-4"><StatusBadge status={e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <Pager base="/dashboard/finance" params={{ q: sp.q, status: sp.status, projectId: sp.projectId, from: sp.from, to: sp.to }} page={list.page} pages={list.pages} />
    </div>
  );
}
