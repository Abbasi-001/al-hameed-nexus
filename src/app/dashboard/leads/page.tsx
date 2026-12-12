import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/server/http";
import { listLeads } from "@/server/leads";
import { formatMoney, toMinor } from "@/lib/money";
import { Pager } from "@/components/pager";
import { Empty } from "@/components/ui";
import { can } from "@/lib/rbac";
import { dayPkt } from "@/lib/datetime";

export const dynamic = "force-dynamic";
type SP = { q?: string; status?: string; page?: string };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("sales.view");
  const sp = await searchParams;
  const r = await listLeads(user, { q: sp.q, status: sp.status, page: Number(sp.page) || 1 });
  const today = new Date();
  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Leads</h1><p className="text-sm text-muted">{r.total} lead(s) · people who may become clients</p></div>
        {can(user.role, "sales.manage") && <Link href="/dashboard/leads/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white"><Plus size={16} /> New lead</Link>}
      </header>
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" aria-label="Search" defaultValue={sp.q} placeholder="Search name, company, phone, city, source…" className="h-10 min-w-64 flex-1 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent" />
        <select name="status" defaultValue={sp.status ?? ""} className="h-10 rounded-xl border border-line bg-white px-3 text-sm">
          <option value="">All stages</option>{["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>
      <section className="card overflow-x-auto">
        {r.items.length === 0 ? <div className="p-5"><Empty title={sp.q || sp.status ? "No matching leads" : "No leads yet"}>Add enquiries here, follow them up, then turn them into clients.</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">ID</th><th scope="col" className="p-4">Name</th><th scope="col" className="p-4">Source</th><th scope="col" className="p-4">Est. value</th><th scope="col" className="p-4">Stage</th><th scope="col" className="p-4">Follow-up</th></tr></thead>
            <tbody>
              {r.items.map((l) => {
                const overdue = l.nextFollowUp && l.nextFollowUp < today && !["WON", "LOST"].includes(l.status);
                return (
                  <tr key={l.id} className="border-b border-line last:border-0 hover:bg-bg-warm/60">
                    <td className="p-4 text-muted">{l.code}</td>
                    <td className="p-4"><Link href={`/dashboard/leads/${l.id}`} className="font-medium hover:text-accent-ink">{l.name}</Link>{l.company && <div className="text-xs text-muted">{l.company}</div>}</td>
                    <td className="p-4">{l.source ?? "—"}</td>
                    <td className="p-4 tabular-nums">{l.estimatedValue ? formatMoney(toMinor(l.estimatedValue.toFixed(2))) : "—"}</td>
                    <td className="p-4">{l.status}</td>
                    <td className={`p-4 ${overdue ? "font-medium text-danger" : ""}`}>{l.nextFollowUp ? dayPkt(l.nextFollowUp) : "—"}{overdue && " (overdue)"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <Pager base="/dashboard/leads" params={{ q: sp.q, status: sp.status }} page={r.page} pages={r.pages} />
    </div>
  );
}