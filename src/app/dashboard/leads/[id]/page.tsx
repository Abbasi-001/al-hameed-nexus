import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { getLead } from "@/server/leads";
import { stampPkt } from "@/lib/datetime";
import { formatMoney, toMinor } from "@/lib/money";
import { DataForm } from "@/components/data-form";
import { ActionButton } from "@/components/action-button";
import { leadFields } from "@/components/lead-fields";
import { Empty } from "@/components/ui";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("sales.view");
  const { id } = await params;
  const l = await getLead(user, id);
  if (!l) notFound();
  const canManage = can(user.role, "sales.manage");
  const open = l.status !== "WON" && l.status !== "LOST";
  return (
    <div className="fade-in mx-auto max-w-5xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted">{l.code}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{l.name}</h1>
          <p className="text-sm text-muted">{[l.company, l.city, l.source, l.status].filter(Boolean).join(" · ")}{l.estimatedValue ? ` · est. ${formatMoney(toMinor(l.estimatedValue.toFixed(2)))}` : ""}</p>
          {l.convertedClient && <p className="mt-1 text-sm">Converted to client <Link className="font-medium text-accent-ink hover:underline" href={`/dashboard/clients/${l.convertedClient.id}`}>{l.convertedClient.code} · {l.convertedClient.fullName}</Link></p>}
        </div>
        {canManage && open && (
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard/quotations/new" className="inline-flex h-8 items-center rounded-xl border border-line bg-white px-3 text-xs hover:bg-bg-warm">New quotation</Link>
            {can(user.role, "crm.manage") && <ActionButton endpoint={`/api/leads/${l.id}/convert`} variant="primary" confirm="Create a client from this lead? This can only be done once.">Convert to client</ActionButton>}
          </div>
        )}
      </header>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Quotations</h2>
        {l.quotations.length === 0 ? <Empty title="No quotations yet" /> : (
          <ul className="divide-y divide-line text-sm">{l.quotations.map((q) => <li key={q.id} className="flex justify-between py-2"><Link href={`/dashboard/quotations/${q.id}`} className="font-medium hover:text-accent-ink">{q.code} · {q.title}</Link><span className="text-muted">{q.status} · {formatMoney(toMinor(q.total.toFixed(2)))}</span></li>)}</ul>
        )}
      </section>

      {canManage && (
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold">Follow-up history</h2>
          <DataForm endpoint={`/api/leads/${l.id}/notes`} fields={[{ name: "text", label: "Add note (call, visit, message)", type: "textarea", required: true }]} submit="Add note" reset />
          <ul className="mt-5 space-y-3 text-sm">{l.log.map((n) => <li key={n.id} className="rounded-xl bg-bg-warm p-3"><p>{n.text}</p><p className="mt-1 text-xs text-muted">{stampPkt(n.createdAt)}</p></li>)}</ul>
        </section>
      )}

      {canManage && l.status !== "WON" && (
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-semibold">Edit lead</h2>
          <DataForm endpoint={`/api/leads/${l.id}`} method="PATCH" fields={leadFields(l)} submit="Save changes" />
        </section>
      )}
    </div>
  );
}