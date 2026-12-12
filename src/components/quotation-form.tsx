"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { computeTotals, parseQuantity, parseTaxBps } from "@/lib/quote-math";

type Line = { description: string; unit: string; quantity: string; unitPrice: string };
export type QuotationFormInitial = { title?: string; party?: string; validUntil?: string; discount?: string; taxPercent?: string; terms?: string; notes?: string; items?: Line[] };

const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";
const blank: Line = { description: "", unit: "", quantity: "1", unitPrice: "" };

/** Quotation editor with a live total that uses the same exact integer maths as the server (the server recomputes and is the authority). */
export function QuotationForm({ endpoint, method = "POST", parties, initial = {}, submit }: {
  endpoint: string; method?: "POST" | "PATCH"; parties: { value: string; label: string }[]; initial?: QuotationFormInitial; submit: string;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>(initial.items?.length ? initial.items : [{ ...blank }]);
  const [discount, setDiscount] = useState(initial.discount ?? "");
  const [tax, setTax] = useState(initial.taxPercent ?? "0");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = useMemo(() => {
    try {
      const items = lines.map((l) => ({ qtyMilli: parseQuantity(l.quantity), unitPrice: l.unitPrice.trim() || "0" }));
      const t = computeTotals(items, discount.trim() || "0", parseTaxBps(tax));
      return { ok: true as const, t };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Check the numbers" };
    }
  }, [lines, discount, tax]);

  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const party = String(fd.get("party") ?? "");
    const body = {
      title: fd.get("title"), validUntil: fd.get("validUntil"), terms: fd.get("terms"), notes: fd.get("notes"), discount, taxPercent: tax,
      clientId: party.startsWith("client:") ? party.slice(7) : "", leadId: party.startsWith("lead:") ? party.slice(5) : "",
      items: lines.map((l) => ({ description: l.description, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice })),
    };
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(endpoint, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: [data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed" });
      else if (data.redirect) router.push(data.redirect);
      else { setMsg({ ok: true, text: "Saved" }); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "Cannot reach the NEXUS server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">Title<span className="text-accent-ink"> *</span></span><input name="title" required defaultValue={initial.title} className={input} placeholder="e.g. Grey structure — 10 Marla house" /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">For<span className="text-accent-ink"> *</span></span>
          <select name="party" required defaultValue={initial.party ?? ""} className={input}><option value="" disabled>— choose client or lead —</option>{parties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Valid until</span><input name="validUntil" type="date" defaultValue={initial.validUntil} className={input} /></label>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Items</p>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-12 gap-2">
            <input aria-label={`Description ${i + 1}`} placeholder="Description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} className={`${input} col-span-12 sm:col-span-5`} />
            <input aria-label={`Unit ${i + 1}`} placeholder="Unit (sq ft)" value={l.unit} onChange={(e) => set(i, { unit: e.target.value })} className={`${input} col-span-3 sm:col-span-2`} />
            <input aria-label={`Quantity ${i + 1}`} placeholder="Qty" inputMode="decimal" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} className={`${input} col-span-3 sm:col-span-2`} />
            <input aria-label={`Unit price ${i + 1}`} placeholder="Unit price" inputMode="decimal" value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} className={`${input} col-span-5 sm:col-span-2`} />
            <button type="button" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} className="col-span-1 grid h-10 place-items-center rounded-xl border border-line bg-white text-muted hover:text-danger disabled:opacity-40"><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" onClick={() => setLines((ls) => [...ls, { ...blank }])} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm hover:bg-bg-warm"><Plus size={14} /> Add line</button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Discount (PKR)</span><input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" className={input} placeholder="0" /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Tax %</span><input value={tax} onChange={(e) => setTax(e.target.value)} inputMode="decimal" className={input} placeholder="0" /></label>
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">Terms</span><textarea name="terms" rows={3} defaultValue={initial.terms} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-accent" placeholder="Payment schedule, what is excluded…" /></label>
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">Internal notes</span><textarea name="notes" rows={2} defaultValue={initial.notes} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-accent" /></label>
      </div>

      <div className="rounded-xl bg-bg-warm p-4 text-sm" aria-live="polite">
        {preview.ok ? (
          <dl className="ml-auto grid max-w-xs grid-cols-2 gap-1 tabular-nums">
            <dt className="text-muted">Subtotal</dt><dd className="text-right">{formatMoney(preview.t.subtotal)}</dd>
            <dt className="text-muted">Discount</dt><dd className="text-right">−{formatMoney(preview.t.discount)}</dd>
            <dt className="text-muted">Tax</dt><dd className="text-right">{formatMoney(preview.t.taxAmount)}</dd>
            <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{formatMoney(preview.t.total)}</dd>
          </dl>
        ) : <p className="text-muted">{preview.error}</p>}
      </div>

      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <Button type="submit" disabled={busy || !preview.ok}>{busy ? "Saving…" : submit}</Button>
    </form>
  );
}