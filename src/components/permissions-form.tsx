"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Item = { key: string; label: string; hint: string };

/** Checkbox list of the grantable permissions. The server re-validates every key (whitelist) and audits the change. */
export function PermissionsForm({ employeeId, items, granted, disabled }: { employeeId: string; items: Item[]; granted: string[]; disabled?: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState<string[]>(granted);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/employees/${employeeId}/permissions`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ permissions: sel }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: data.error ?? "Could not save" });
      else { setMsg({ ok: true, text: "Saved" }); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "Cannot reach the NEXUS server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {items.map((i) => (
        <label key={i.key} className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" disabled={disabled || busy} checked={sel.includes(i.key)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, i.key] : s.filter((k) => k !== i.key)))} />
          <span><span className="font-medium">{i.label}</span><span className="block text-xs text-muted">{i.hint}</span></span>
        </label>
      ))}
      <div className="flex items-center gap-3">
        <button onClick={save} disabled={disabled || busy} className="h-10 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy ? "Saving…" : "Save permissions"}</button>
        {msg && <span role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
