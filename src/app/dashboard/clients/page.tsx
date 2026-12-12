import Link from "next/link";
import { Download, MessageCircle, Plus } from "lucide-react";
import { requireUser } from "@/server/http";
import { listClients } from "@/server/clients";
import { whatsappLink } from "@/lib/phone";
import { formatMoney, toMinor } from "@/lib/money";
import { Pager } from "@/components/pager";
import { Empty } from "@/components/ui";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

type SP = { q?: string; status?: string; sort?: string; dir?: string; page?: string };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("crm.view");
  const sp = await searchParams;
  const r = await listClients(user, { q: sp.q, status: sp.status, sort: sp.sort, dir: sp.dir, page: Number(sp.page) || 1 });
  const sortLink = (key: string, label: string) => {
    const dir = sp.sort === key && sp.dir === "asc" ? "desc" : "asc";
    const qs = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), sort: key, dir });
    return <Link href={`/dashboard/clients?${qs}`} className="hover:text-ink">{label}{sp.sort === key ? (sp.dir === "asc" ? " ↑" : " ↓") : ""}</Link>;
  };
  const exportQs = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}) });

  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Clients</h1><p className="text-sm text-muted">{r.total} client(s)</p></div>
        <div className="flex gap-2">
          {can(user.role, "crm.manage") && <a href={`/api/clients/export?${exportQs}`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm"><Download size={16} /> Export CSV</a>}
          <Link href="/dashboard/clients/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:bg-accent-ink"><Plus size={16} /> New client</Link>
        </div>
      </header>

      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" aria-label="Search" defaultValue={sp.q} placeholder="Search name, company, phone, city, ID…" className="h-10 min-w-64 flex-1 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent" />
        <select name="status" defaultValue={sp.status ?? ""} className="h-10 rounded-xl border border-line bg-white px-3 text-sm">
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="PROSPECT">Prospect</option><option value="INACTIVE">Inactive</option>
        </select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>

      <section className="card overflow-x-auto">
        {r.items.length === 0 ? <div className="p-5"><Empty title={sp.q || sp.status ? "No matching clients" : "No clients yet"}>{sp.q || sp.status ? "Try a different search or filter." : "Create your first client to start tracking projects and payments."}</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr><th scope="col" className="p-4">{sortLink("code", "ID")}</th><th scope="col" className="p-4">{sortLink("fullName", "Name")}</th><th scope="col" className="p-4">{sortLink("city", "City")}</th><th scope="col" className="p-4">Projects</th><th scope="col" className="p-4">Contract value</th><th scope="col" className="p-4">Status</th><th scope="col" className="relative p-4"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {r.items.map((c) => {
                const wa = whatsappLink(c.phone);
                return (
                  <tr key={c.id} className="border-b border-line last:border-0 hover:bg-bg-warm/60">
                    <td className="p-4 text-muted">{c.code}</td>
                    <td className="p-4"><Link href={`/dashboard/clients/${c.id}`} className="font-medium hover:text-accent-ink">{c.fullName}</Link>{c.company && <div className="text-xs text-muted">{c.company}</div>}</td>
                    <td className="p-4">{c.city ?? "—"}</td>
                    <td className="p-4 tabular-nums">{c.projectCount}</td>
                    <td className="p-4 tabular-nums">{formatMoney(toMinor(c.contractValue.toFixed(2)))}</td>
                    <td className="p-4">{c.status}</td>
                    <td className="p-4 text-right">{wa && <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${c.fullName}`} className="inline-flex text-ok hover:opacity-70"><MessageCircle size={18} /></a>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <Pager base="/dashboard/clients" params={{ q: sp.q, status: sp.status, sort: sp.sort, dir: sp.dir }} page={r.page} pages={r.pages} />
    </div>
  );
}
