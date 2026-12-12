import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { fmtQty, getMaterial, projectOptions } from "@/server/inventory";
import { stampPkt } from "@/lib/datetime";
import { formatMoney, toMinor } from "@/lib/money";
import { DataForm } from "@/components/data-form";
import { MovementForm } from "@/components/movement-form";
import { materialFields } from "@/components/material-fields";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const LABEL = { RECEIVE: "Received", ISSUE: "Issued", ADJUST: "Adjusted" } as const;

export default async function MaterialDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("inventory.manage");
  const { id } = await params;
  const m = await getMaterial(user, id);
  if (!m) notFound();
  const projects = await projectOptions(user);
  return (
    <div className="fade-in mx-auto max-w-5xl space-y-8">
      <header>
        <p className="text-xs text-muted">{m.code}{m.category ? ` · ${m.category}` : ""}{!m.active ? " · inactive" : ""}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{m.name}</h1>
        <p className={`mt-1 text-lg tabular-nums ${m.low ? "font-semibold text-danger" : ""}`}>On hand: {fmtQty(m.onHandMilli)} {m.unit}{m.low ? " — at or below reorder level" : ""}</p>
      </header>

      {m.active && <section className="card p-5"><h2 className="mb-4 text-sm font-semibold">Record movement</h2><MovementForm materialId={m.id} unit={m.unit} projects={projects} /></section>}

      <section className="card overflow-x-auto p-5">
        <h2 className="mb-3 text-sm font-semibold">Movement history</h2>
        {m.movements.length === 0 ? <Empty title="No movements yet" /> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="py-2">When</th><th scope="col" className="py-2">Type</th><th scope="col" className="py-2 text-right">Change</th><th scope="col" className="py-2">Project</th><th scope="col" className="py-2 text-right">Unit cost</th><th scope="col" className="py-2">Note</th></tr></thead>
            <tbody>
              {m.movements.map((v) => (
                <tr key={v.id} className="border-b border-line last:border-0">
                  <td className="py-2 text-muted">{stampPkt(v.createdAt)}</td><td className="py-2">{LABEL[v.kind]}</td>
                  <td className={`py-2 text-right tabular-nums ${v.delta < 0 ? "text-danger" : "text-ok"}`}>{v.delta > 0 ? "+" : ""}{fmtQty(v.delta)} {m.unit}</td>
                  <td className="py-2">{v.project ? <Link href={`/dashboard/projects/${v.project.id}`} className="hover:text-accent-ink">{v.project.code}</Link> : "—"}</td>
                  <td className="py-2 text-right tabular-nums">{v.unitCost ? formatMoney(toMinor(v.unitCost.toFixed(2))) : "—"}</td><td className="py-2">{v.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-muted">History cannot be edited or deleted. Fix a mistake with an adjustment.</p>
      </section>

      <section className="card p-5"><h2 className="mb-4 text-sm font-semibold">Edit material</h2><DataForm endpoint={`/api/inventory/materials/${m.id}`} method="PATCH" fields={materialFields(m, true)} submit="Save changes" /></section>
    </div>
  );
}