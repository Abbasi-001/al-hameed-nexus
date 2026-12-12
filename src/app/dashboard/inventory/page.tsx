import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/server/http";
import { fmtQty, listMaterials } from "@/server/inventory";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
type SP = { q?: string; low?: string; inactive?: string };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("inventory.manage");
  const sp = await searchParams;
  const rows = await listMaterials(user, { q: sp.q, low: sp.low === "1", includeInactive: sp.inactive === "1" });
  const lowCount = rows.filter((r) => r.low).length;
  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Inventory</h1><p className="text-sm text-muted">{rows.length} material(s){lowCount ? ` · ${lowCount} at or below reorder level` : ""}</p></div>
        <Link href="/dashboard/inventory/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white"><Plus size={16} /> New material</Link>
      </header>
      <p className="rounded-xl bg-bg-warm p-3 text-xs text-muted">Stock quantities are tracked here only. Receiving stock does not post a ledger entry; record the purchase payment in Finance as usual.</p>
      <form className="flex flex-wrap items-center gap-3" role="search">
        <input name="q" aria-label="Search" defaultValue={sp.q} placeholder="Search name, code, category…" className="h-10 min-w-64 flex-1 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent" />
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="low" value="1" defaultChecked={sp.low === "1"} /> Low stock only</label>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="inactive" value="1" defaultChecked={sp.inactive === "1"} /> Show inactive</label>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>
      <section className="card overflow-x-auto">
        {rows.length === 0 ? <div className="p-5"><Empty title="No materials yet">Add cement, steel, sand… then record what you receive and issue.</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">Code</th><th scope="col" className="p-4">Material</th><th scope="col" className="p-4">Category</th><th scope="col" className="p-4 text-right">On hand</th><th scope="col" className="p-4 text-right">Reorder at</th><th scope="col" className="p-4">Status</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="border-b border-line last:border-0 hover:bg-bg-warm/60">
                  <td className="p-4 text-muted">{m.code}</td>
                  <td className="p-4"><Link href={`/dashboard/inventory/${m.id}`} className="font-medium hover:text-accent-ink">{m.name}</Link></td>
                  <td className="p-4">{m.category ?? "—"}</td>
                  <td className={`p-4 text-right tabular-nums ${m.low ? "font-semibold text-danger" : ""}`}>{fmtQty(m.onHandMilli)} {m.unit}</td>
                  <td className="p-4 text-right tabular-nums">{m.reorderMilli ? `${fmtQty(m.reorderMilli)} ${m.unit}` : "—"}</td>
                  <td className="p-4">{!m.active ? "Inactive" : m.low ? "Low stock" : "OK"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}