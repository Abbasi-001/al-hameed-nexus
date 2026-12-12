"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

type Opt = { value: string; label: string };
const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";

function Label({ children }: { children: React.ReactNode }) {
  return <span className="mb-1.5 block text-sm font-medium">{children}</span>;
}

/**
 * Friendly entry form: users pick income / expense / transfer; the server builds the balanced debit-credit entry.
 * One idempotency key per opened form, reused on retries, so a double-click or flaky network can never post twice.
 */
export function EntryForm({ today, projects, incomeTypes, expenseTypes, endpoint = "/api/finance/entries" }: { today: string; projects: Opt[]; incomeTypes: Opt[]; expenseTypes: Opt[]; endpoint?: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<"income" | "expense" | "transfer">("income");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = { ...Object.fromEntries(new FormData(form)), kind, idempotencyKey: key };
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError([data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Failed");
      else {
        // A new request id for the NEXT entry; otherwise a second submit on this same page would be treated as a replay and silently dropped.
        setKey(crypto.randomUUID());
        form.reset();
        setNotice(data.duplicate ? "This entry had already been saved; nothing new was created." : "Entry submitted for approval.");
        router.push(data.redirect);
        router.refresh();
      }
    } catch {
      setError("Cannot reach the NEXUS server. Your entry was NOT saved; it is safe to try again.");
    } finally {
      setBusy(false);
    }
  }

  const methods: Opt[] = [{ value: "CASH", label: "Cash in hand" }, { value: "BANK", label: "Bank account" }];

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="inline-flex rounded-xl border border-line bg-bg-warm p-1 text-sm" role="tablist">
        {(["income", "expense", "transfer"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={cn("rounded-lg px-4 py-1.5 capitalize transition", kind === k ? "bg-white font-medium shadow-sm" : "text-muted")}>{k}</button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label><Label>Date</Label><input name="date" type="date" required defaultValue={today} className={input} /></label>
        <label><Label>Amount (PKR)</Label><input name="amount" inputMode="decimal" required placeholder="25000.00" className={input} /></label>

        {kind === "income" && <label><Label>Type</Label><select name="type" className={input}>{incomeTypes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
        {kind === "expense" && <label><Label>Category</Label><select name="type" className={input}>{expenseTypes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}

        {kind !== "transfer" && <label><Label>{kind === "income" ? "Received into" : "Paid from"}</Label><select name="method" className={input}>{methods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
        {kind === "transfer" && (
          <>
            <label><Label>From</Label><select name="from" className={input} defaultValue="BANK">{methods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
            <label><Label>To</Label><select name="to" className={input} defaultValue="CASH">{methods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
          </>
        )}

        {kind !== "transfer" && (
          <label className="sm:col-span-2"><Label>Project (optional)</Label>
            <select name="projectId" className={input}><option value="">— company-level / no project —</option>{projects.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          </label>
        )}
        {kind === "expense" && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="onCredit" className="size-4 accent-[var(--color-accent)]" /> Bought on credit (creates a payable; nothing leaves cash/bank now)</label>
        )}
        <label className="sm:col-span-2"><Label>Description</Label><input name="description" required minLength={2} placeholder="e.g. 200 bags cement – Bahria Town site" className={input} /></label>
      </div>

      <p className="rounded-xl bg-bg-warm p-3 text-xs text-muted">New entries are <b>pending</b> until approved by an authorised administrator. Only approved entries appear in balances and reports. </p>
      {notice && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-ok">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Submit for approval"}</Button>
    </form>
  );
}
