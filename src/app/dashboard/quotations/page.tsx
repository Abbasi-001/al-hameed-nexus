import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/server/http";
import { listQuotations } from "@/server/quotations";
import { formatMoney, toMinor } from "@/lib/money";
import { Pager } from "@/components/pager";
import { Empty } from "@/components/ui";
import { can } from "@/lib/rbac";
import { dayPkt } from "@/lib/datetime";

export const dynamic = "force-dynamic";
type SP = { q?: string; status?: string; page?: string };

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("sales.view");
  const sp = await searchParams;
  const r = await listQuotations(user, { q: sp.q, status: sp.status, page: Number(sp.page) || 1 });
  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Quotations</h1><p className="text-sm text-muted">{r.total} quotation(s)</p></div>
        {can(user.role, "sales.manage") && <Link href="/dashboard/quotations/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white"><Plus size={16} /> New quotation</Link>}
      </header>
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" aria-label="Search" defaultValue={sp.q} placeholder="Search number, title, client or lead…" className="h-10 min-w-64 flex-1 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent" />
        <select name="status" defaultValue={sp.status ?? ""} className="h-10 rounded-xl border border-line bg-white px-3 text-sm">
          <option value="">All statuses</option>{["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>
      <section className="card overflow-x-auto">
        {r.items.length === 0 ? <div className="p-5"><Empty title={sp.q || sp.status ? "No matching quotations" : "No quotations yet"}>Price the work for a client or lead, send it, then turn the accepted quotation into a project.</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">No.</th><th scope="col" className="p-4">Title</th><th scope="col" className="p-4">For</th><th scope="col" className="p-4">Total</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4">Valid until</th></tr></thead>
            <tbody>
              {r.items.map((q) => (
                <tr key={q.id} className="border-b border-line last:border-0 hover:bg-bg-warm/60">
                  <td className="p-4 text-muted">{q.code}</td>
                  <td className="p-4"><Link href={`/dashboard/quotations/${q.id}`} className="font-medium hover:text-accent-ink">{q.title}</Link></td>
                  <td className="p-4">{q.client?.fullName ?? q.lead?.name ?? "—"}</td>
                  <td className="p-4 tabular-nums">{formatMoney(toMinor(q.total.toFixed(2)))}</td>
                  <td className="p-4">{q.status}</td>
                  <td className="p-4">{q.validUntil ? dayPkt(q.validUntil) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <Pager base="/dashboard/quotations" params={{ q: sp.q, status: sp.status }} page={r.page} pages={r.pages} />
    </div>
  );
}