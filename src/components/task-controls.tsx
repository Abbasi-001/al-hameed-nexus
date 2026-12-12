"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const input = "rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent";
const btn = "h-10 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50";

/** Progress report, comment and file upload for one task. Every call is re-authorised on the server. */
export function TaskControls({ taskId, progressPct, done, isAdmin, priority, dueDate }: { taskId: string; progressPct: number; done: boolean; isAdmin: boolean; priority: string; dueDate: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function call(url: string, init: RequestInit) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(url, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) setErr([data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed");
      else router.refresh();
      return res.ok && data.ok !== false;
    } catch {
      setErr("Cannot reach the NEXUS server.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  return (
    <div className="space-y-5">
      {!done && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await call(`/api/tasks/${taskId}/progress`, json({ progressPct: Number(f.get("pct")), note: f.get("note") }));
        }}>
          <label className="text-xs text-muted">Progress %<input name="pct" type="number" min={0} max={100} defaultValue={progressPct} required className={`${input} mt-1 block h-10 w-24`} /></label>
          <label className="min-w-48 flex-1 text-xs text-muted">Note (optional)<input name="note" maxLength={1000} className={`${input} mt-1 block h-10 w-full`} /></label>
          <button className={btn} disabled={busy}>Report progress</button>
        </form>
      )}

      <form className="space-y-2" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (await call(`/api/tasks/${taskId}/comments`, json({ body: new FormData(form).get("body") }))) form.reset();
      }}>
        <textarea name="body" required maxLength={2000} rows={2} placeholder="Write a comment…" className={`${input} w-full py-2`} />
        <button className={btn} disabled={busy}>Add comment</button>
      </form>

      <form className="flex flex-wrap items-center gap-3" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        if (await call(`/api/tasks/${taskId}/attachments`, { method: "POST", body: fd })) form.reset();
      }}>
        <input name="file" type="file" required className="text-sm" />
        <button className={btn} disabled={busy}>Attach file</button>
      </form>

      {isAdmin && (
        <form className="flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await call(`/api/tasks/${taskId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ priority: f.get("priority"), dueDate: f.get("dueDate") }) });
        }}>
          <label className="text-xs text-muted">Priority<select name="priority" defaultValue={priority} className={`${input} mt-1 block h-10`}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label>
          <label className="text-xs text-muted">Deadline<input name="dueDate" type="date" defaultValue={dueDate} className={`${input} mt-1 block h-10`} /></label>
          <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm" disabled={busy}>Save</button>
          {done && <button type="button" className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm" disabled={busy} onClick={() => { if (confirm("Reopen this task?")) void call(`/api/tasks/${taskId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ reopen: true }) }); }}>Reopen task</button>}
        </form>
      )}
      {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{err}</p>}
    </div>
  );
}
