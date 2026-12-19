"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { VerifiedBadge } from "@/components/verified-badge";
import { VERIFIED_PRICE_PKR } from "@/lib/verified";

export interface VerificationState { verified: boolean; pending: boolean; whatsappUrl: string | null }

export function VerificationCard({ state }: { state: VerificationState }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buy() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/verification", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; whatsappUrl?: string | null };
      if (!res.ok || j.ok === false) { setError(j.error ?? "Could not send the request."); setBusy(false); return; }
      router.refresh();
      if (j.whatsappUrl) window.location.href = j.whatsappUrl; // continue the payment on WhatsApp
      else setBusy(false);
    } catch {
      setError("Network problem. Please try again.");
      setBusy(false);
    }
  }

  if (state.verified) return <p className="flex items-center gap-2 text-sm"><VerifiedBadge size={22} /> You have the blue verified tick for life.</p>;
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm"><VerifiedBadge size={22} /> Blue verified tick · <b>Rs {VERIFIED_PRICE_PKR.toLocaleString("en-US")}</b> · lifetime</p>
      {state.pending ? (
        <div className="space-y-2">
          <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Your request is with the administrator. It becomes active after the payment is confirmed and approved.</p>
          {state.whatsappUrl && <a href={state.whatsappUrl} className="inline-flex h-10 items-center rounded-xl border border-line px-4 text-sm font-medium hover:bg-bg-warm">Open WhatsApp again</a>}
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => void buy()} className="inline-flex h-10 items-center rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:brightness-90 disabled:opacity-50">{busy ? "Please wait…" : `Get verified · Rs ${VERIFIED_PRICE_PKR.toLocaleString("en-US")}`}</button>
      )}
      {!state.whatsappUrl && !state.verified && <p className="text-xs text-muted">The administrator has not set the WhatsApp number yet, so the request is saved here only. Contact the administrator to pay.</p>}
      <p className="text-xs text-muted">Pressing the button saves your request and opens WhatsApp to pay the administrator. The tick appears after the administrator approves it.</p>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
