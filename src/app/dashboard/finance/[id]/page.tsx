import Link from "next/link";
import { stampPkt } from "@/lib/datetime";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { getEntry } from "@/server/finance";
import { can } from "@/lib/rbac";
import { formatMoney, toMinor } from "@/lib/money";
import { StatusBadge } from "@/components/status-badge";
import { ActionButton } from "@/components/action-button";
import { ReasonButton } from "@/components/reason-button";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function EntryDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("finance.view");
  const { id } = await params;
  const d = await getEntry(user, id);
  if (!d) notFound();
  const { entry: e } = d;
  const total = e.lines.reduce((s, l) => s + toMinor(l.debit.toString()), 0n);
  const own = e.createdById === user.id;
  const canApprove = can(user.role, "finance.approve");
  const isReversal = Boolean(e.reversesId);
  const pendingReversal = await db.reversalRequest.findFirst({ where: { entryId: e.id, status: "PENDING" } });
  const canReverse = can(user.role, "finance.reverse");

  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/dashboard/finance" className="text-xs text-muted hover:text-accent-ink">← All transactions</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{e.txId}</h1>
          <p className="text-sm text-muted">{e.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={e.status} />
          {e.status === "PENDING_APPROVAL" && canApprove && (
            <>
              <ActionButton variant="primary" endpoint={`/api/finance/entries/${e.id}/approve`} confirm={own ? "You entered this yourself. It will be approved only if company policy allows self-approval for this amount. Continue?" : "Approve and post this entry? It will then appear in balances and reports."}>Approve</ActionButton>
              <ReasonButton endpoint={`/api/finance/entries/${e.id}/reject`} label="Reject" prompt="Reason for rejecting this entry:" danger />
            </>
          )}
          {e.status === "POSTED" && !e.reversedBy && !isReversal && canReverse && !pendingReversal && (
            <ReasonButton endpoint={`/api/finance/entries/${e.id}/reverse`} label="Request reversal" prompt="Reason for reversing this posted entry. A different user must approve it before the mirror entry is posted:" danger />
          )}
          {pendingReversal && canReverse && pendingReversal.requestedById !== user.id && e.createdById !== user.id && (
            <>
              <ActionButton variant="primary" endpoint={`/api/finance/reversals/${pendingReversal.id}/approve`} confirm="Approve the reversal? A mirror entry will be posted now.">Approve reversal</ActionButton>
              <ReasonButton endpoint={`/api/finance/reversals/${pendingReversal.id}/reject`} label="Reject reversal" prompt="Reason for rejecting this reversal request:" danger />
            </>
          )}
        </div>
      </header>

      <section className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Date", e.date.toISOString().slice(0, 10)],
          ["Amount", formatMoney(total, e.currency)],
          ["Category", e.category ?? "—"],
          ["Payment method", e.paymentMethod ?? "—"],
          ["Project", e.project ? `${e.project.code} · ${e.project.name}` : "—"],
          ["Entered by", d.createdBy ?? "—"],
          ["Approved / decided by", d.approvedBy ?? "—"],
          ["Decision time", e.approvedAt ? stampPkt(e.approvedAt) : "—"],
        ].map(([k, v]) => (<div key={k} className="card p-4"><p className="text-xs uppercase tracking-wide text-muted">{k}</p><p className="mt-1 font-medium">{v}</p></div>))}
      </section>

      {pendingReversal && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Reversal requested and waiting for a different user to approve it. Reason: “{pendingReversal.reason}”</p>}

      {(e.reversedBy || e.reverses) && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          {e.reversedBy && <>This entry was reversed by <Link className="underline" href={`/dashboard/finance/${e.reversedBy.id}`}>{e.reversedBy.txId}</Link>. </>}
          {e.reverses && <>This is a reversal of <Link className="underline" href={`/dashboard/finance/${e.reverses.id}`}>{e.reverses.txId}</Link>.</>}
        </p>
      )}

      <section className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">Account</th><th scope="col" className="p-4 text-right">Debit</th><th scope="col" className="p-4 text-right">Credit</th></tr></thead>
          <tbody>
            {e.lines.map((l) => (
              <tr key={l.id} className="border-b border-line last:border-0">
                <td className="p-4">{l.account.code} · {l.account.name}</td>
                <td className="p-4 text-right tabular-nums">{toMinor(l.debit.toString()) > 0n ? formatMoney(toMinor(l.debit.toString()), e.currency) : ""}</td>
                <td className="p-4 text-right tabular-nums">{toMinor(l.credit.toString()) > 0n ? formatMoney(toMinor(l.credit.toString()), e.currency) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
        <span>Supporting documents (receipts, invoices) for this entry.</span>
        <span className="flex gap-3"><Link className="text-accent-ink hover:underline" href={`/dashboard/documents?entryId=${e.id}`}>View files</Link><Link className="text-accent-ink hover:underline" href={`/dashboard/documents?entryId=${e.id}&category=RECEIPT`}>Attach a file</Link></span>
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Audit history</h2>
        <ul className="space-y-1.5 text-sm">
          {d.audits.map((a, i) => (
            <li key={i} className="flex justify-between gap-3"><span>{a.action.replace(/^finance\.(entry_)?/, "").replaceAll("_", " ")}{(a.metadata as { reason?: string } | null)?.reason ? ` — “${(a.metadata as { reason: string }).reason}”` : ""}</span><span className="shrink-0 text-muted">{stampPkt(a.at)}</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
