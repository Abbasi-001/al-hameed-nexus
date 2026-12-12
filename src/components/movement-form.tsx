"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";
const newKey = () => crypto.randomUUID();

/** Records one stock movement. A fresh request id per form fill means a double click or retry records it once. */
export function MovementForm({ materialId, unit, projects }: { materialId: string; unit: string; projects: { value: string; label: string }[] }) {
  const router = useRouter();
  const [kind, setKind] = useState("RECEIVE");
  const [key, setKey] = useState(newKey);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/inventory/movements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fd, materialId, kind, requestId: key }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: [data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed" });
      else { setMsg({ ok: true, text: "Recorded" }); form.reset(); setKey(newKey()); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "Cannot reach the NEXUS server. The movement may or may not have been recorded; reload the page and check the history before trying again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Movement</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
            <option value="RECEIVE">Receive (purchase / delivery)</option><option value="ISSUE">Issue to project / site</option>
            <option value="ADJUST_UP">Adjust up (count correction)</option><option value="ADJUST_DOWN">Adjust down (damage / loss / count)</option>
          </select></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Quantity ({unit})<span className="text-accent-ink"> *</span></span><input name="quantity" required inputMode="decimal" className={input} /></label>
        {kind === "ISSUE" && <label className="block text-sm"><span className="mb-1.5 block font-medium">Project</span>
          <select name="projectId" defaultValue="" className={input}><option value="">— none —</option>{projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>}
        {kind === "RECEIVE" && <label className="block text-sm"><span className="mb-1.5 block font-medium">Unit cost (PKR)</span><input name="unitCost" inputMode="decimal" className={input} /></label>}
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">Note{kind.startsWith("ADJUST") && <span className="text-accent-ink"> * (reason)</span>}</span><input name="note" className={input} placeholder="Supplier, challan no., reason…" /></label>
      </div>
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record movement"}</Button>
    </form>
  );
}