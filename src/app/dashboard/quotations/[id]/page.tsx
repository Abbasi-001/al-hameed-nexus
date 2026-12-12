import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { getQuotation, quotationParties } from "@/server/quotations";
import { formatMoney, toMinor } from "@/lib/money";
import { stampPkt, dayPkt } from "@/lib/datetime";
import { ActionButton } from "@/components/action-button";
import { PrintButton } from "@/components/print-button";
import { QuotationForm } from "@/components/quotation-form";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const money = (d: { toFixed(n: number): string }) => formatMoney(toMinor(d.toFixed(2)));
const qty = (milli: number) => (milli / 1000).toString();

export default async function QuotationDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("sales.view");
  const { id } = await params;
  const q = await getQuotation(user, id);
  if (!q) notFound();
  const manage = can(user.role, "sales.manage");
  const who = q.client ?? q.lead;
  const draft = q.status === "DRAFT";
  const parties = draft && manage ? await quotationParties(user) : [];

  return (
    <div className="fade-in mx-auto max-w-4xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <p className="text-xs text-muted">{q.code}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{q.title}</h1>
          <p className="text-sm text-muted">{q.status}{q.sentAt ? ` · sent ${stampPkt(q.sentAt)}` : ""}{q.decidedAt ? ` · decided ${stampPkt(q.decidedAt)}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PrintButton />
          {manage && draft && <ActionButton endpoint={`/api/quotations/${q.id}/send`} variant="primary" confirm="Mark this quotation as sent? Its items will be locked.">Mark as sent</ActionButton>}
          {manage && q.status === "SENT" && (
            <>
              <ActionButton endpoint={`/api/quotations/${q.id}/accept`} variant="primary" confirm="Record that the customer accepted this quotation?">Accepted</ActionButton>
              <ActionButton endpoint={`/api/quotations/${q.id}/reject`} confirm="Record that the customer rejected this quotation?">Rejected</ActionButton>
              <ActionButton endpoint={`/api/quotations/${q.id}/expire`} confirm="Mark this quotation as expired?">Expired</ActionButton>
            </>
          )}
          {manage && q.status === "ACCEPTED" && !q.project && can(user.role, "projects.manage") && (
            <ActionButton endpoint={`/api/quotations/${q.id}/project`} variant="primary" confirm="Create a project from this quotation? This can only be done once.">Create project</ActionButton>
          )}
        </div>
      </header>

      {q.project && <p className="text-sm print:hidden">Project created: <Link className="font-medium text-accent-ink hover:underline" href={`/dashboard/projects/${q.project.id}`}>{q.project.code}</Link></p>}

      <article className="card space-y-6 p-6 print:border-0 print:p-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <img src="/brand/logo.png" alt="Al-Hameed Construction" width={176} height={48} className="max-h-12 w-auto object-contain" />
            <p className="mt-3 text-lg font-semibold">Quotation {q.code}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-medium">{who ? ("fullName" in who ? who.fullName : who.name) : "—"}</p>
            {who?.company && <p className="text-muted">{who.company}</p>}
            {who?.phone && <p className="text-muted">{who.phone}</p>}
            <p className="mt-2 text-muted">Date: {dayPkt(q.createdAt)}{q.validUntil ? ` · Valid until ${dayPkt(q.validUntil)}` : ""}</p>
          </div>
        </div>
        <p className="font-medium">{q.title}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="py-2">#</th><th scope="col" className="py-2">Description</th><th scope="col" className="py-2 text-right">Qty</th><th scope="col" className="py-2">Unit</th><th scope="col" className="py-2 text-right">Unit price</th><th scope="col" className="py-2 text-right">Amount</th></tr></thead>
            <tbody>
              {q.items.map((i, n) => (
                <tr key={i.id} className="border-b border-line last:border-0">
                  <td className="py-2 text-muted">{n + 1}</td><td className="py-2">{i.description}</td><td className="py-2 text-right tabular-nums">{qty(i.qtyMilli)}</td><td className="py-2">{i.unit ?? ""}</td>
                  <td className="py-2 text-right tabular-nums">{money(i.unitPrice)}</td><td className="py-2 text-right tabular-nums">{money(i.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto grid max-w-xs grid-cols-2 gap-1 text-sm tabular-nums">
          <dt className="text-muted">Subtotal</dt><dd className="text-right">{money(q.subtotal)}</dd>
          <dt className="text-muted">Discount</dt><dd className="text-right">−{money(q.discount)}</dd>
          <dt className="text-muted">Tax ({(q.taxBps / 100).toString()}%)</dt><dd className="text-right">{money(q.taxAmount)}</dd>
          <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{money(q.total)}</dd>
        </dl>
        {q.terms && <div className="text-sm"><p className="mb-1 font-medium">Terms</p><p className="whitespace-pre-line text-muted">{q.terms}</p></div>}
      </article>

      {manage && draft && (
        <section className="card p-5 print:hidden">
          <h2 className="mb-4 text-sm font-semibold">Edit draft</h2>
          <QuotationForm
            endpoint={`/api/quotations/${q.id}`} method="PATCH" parties={parties} submit="Save draft"
            initial={{
              title: q.title, party: q.clientId ? `client:${q.clientId}` : `lead:${q.leadId}`, validUntil: q.validUntil ? dayPkt(q.validUntil) : "",
              discount: q.discount.toFixed(2), taxPercent: (q.taxBps / 100).toString(), terms: q.terms ?? "", notes: q.notes ?? "",
              items: q.items.map((i) => ({ description: i.description, unit: i.unit ?? "", quantity: qty(i.qtyMilli), unitPrice: i.unitPrice.toFixed(2) })),
            }}
          />
        </section>
      )}
    </div>
  );
}