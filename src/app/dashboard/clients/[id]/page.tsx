import Link from "next/link";
import { stampPkt } from "@/lib/datetime";
import { notFound } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { requireUser } from "@/server/http";
import { getClient } from "@/server/clients";
import { whatsappLink } from "@/lib/phone";
import { formatMoney, toMinor } from "@/lib/money";
import { DataForm } from "@/components/data-form";
import { clientFields } from "@/components/field-sets";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ClientDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("crm.view");
  const { id } = await params;
  const c = await getClient(user, id);
  if (!c) notFound();
  const wa = whatsappLink(c.phone);
  const total = c.projects.reduce((s, p) => s + toMinor(p.contractValue.toString()), 0n);

  return (
    <div className="fade-in mx-auto max-w-5xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted">{c.code}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{c.fullName}</h1>
          <p className="text-sm text-muted">{[c.company, c.city, c.status].filter(Boolean).join(" · ")}</p>
        </div>
        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm"><MessageCircle size={16} className="text-ok" /> WhatsApp</a>}
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><p className="text-xs uppercase tracking-wide text-muted">Projects</p><p className="mt-2 text-2xl font-semibold">{c.projects.length}</p></div>
        <div className="card p-5"><p className="text-xs uppercase tracking-wide text-muted">Total contract value</p><p className="mt-2 text-2xl font-semibold tabular-nums">{formatMoney(total)}</p></div>
        <div className="card p-5"><p className="text-xs uppercase tracking-wide text-muted">Payments / outstanding</p><p className="mt-2 text-sm text-muted">Per-client payments and outstanding balance are not tracked yet; see Finance for company-wide figures.</p></div>
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Project history</h2>
        {c.projects.length === 0 ? <Empty title="No projects yet" /> : (
          <ul className="divide-y divide-line text-sm">
            {c.projects.map((p) => <li key={p.id} className="flex justify-between py-2"><Link href={`/dashboard/projects/${p.id}`} className="font-medium hover:text-accent-ink">{p.code} · {p.name}</Link><span className="text-muted">{p.status} · {p.progressPct}%</span></li>)}
          </ul>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Communication history</h2>
        <DataForm endpoint={`/api/clients/${c.id}/notes`} fields={[{ name: "text", label: "Add note (call, meeting, message)", type: "textarea", required: true }]} submit="Add note" reset />
        <ul className="mt-5 space-y-3 text-sm">
          {c.noteLog.map((n) => <li key={n.id} className="rounded-xl bg-bg-warm p-3"><p>{n.text}</p><p className="mt-1 text-xs text-muted">{stampPkt(n.createdAt)}</p></li>)}
        </ul>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold">Edit client</h2>
        <DataForm endpoint={`/api/clients/${c.id}`} method="PATCH" fields={clientFields(c)} submit="Save changes" />
      </section>
    </div>
  );
}
