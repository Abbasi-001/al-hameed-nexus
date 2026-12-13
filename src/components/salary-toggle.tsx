"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** One checkbox per employee: tick = salary paid for the month; untick asks for a reason. */
export function SalaryToggle({ userId, month, name, paid }: { userId: string; month: string; name: string; paid: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(paid);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Follow the server after a refresh (adjusting state during render, as React recommends, instead of an effect).
  const [seen, setSeen] = useState(paid);
  if (paid !== seen) { setSeen(paid); setOn(paid); }

  async function change(next: boolean) {
    let reason: string | undefined;
    if (!next) {
      const typed = window.prompt(`Why is the tick being removed for ${name}? (at least 5 characters)`);
      if (typed === null) return;
      reason = typed;
    }
    setBusy(true);
    setErr(null);
    setOn(next); // show the tick at once; it is put back if the server refuses
    try {
      const res = await fetch("/api/salary", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId, month, paid: next, reason }) });
      if (!res.ok) { setOn(!next); setErr((await res.json().catch(() => ({}))).error ?? "Failed"); }
      else router.refresh();
    } catch {
      setOn(!next);
      setErr("Cannot reach the NEXUS server. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} className="h-5 w-5 accent-[var(--color-accent,#F06422)]" aria-label={`Salary paid for ${name}`} />
        <span>{on ? "Paid" : "Not paid"}</span>
      </label>
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </span>
  );
}
