"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";

export interface MyReport { id: string; kind: "BUG" | "CHANGE"; message: string; status: "OPEN" | "IN_PROGRESS" | "DONE" | "DECLINED"; adminNote: string | null; createdAt: string }

const STATUS: Record<MyReport["status"], string> = { OPEN: "New", IN_PROGRESS: "In progress", DONE: "Done", DECLINED: "Declined" };

/** "Report a problem or ask for a change": sits at the bottom of every employee page and goes to the administrator's Changes tab. */
export function ReportBox({ reports }: { reports: MyReport[] }) {
  const path = usePathname();
  const router = useRouter();
  const [kind, setKind] = useState<"BUG" | "CHANGE">("BUG");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 5) return setMsg({ ok: false, text: "Write a few words (at least 5 characters)." });
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, message, page: path }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; issues?: string[] };
      if (!res.ok || j.ok === false) setMsg({ ok: false, text: j.issues?.[0] ?? j.error ?? "Could not send the report." });
      else { setMsg({ ok: true, text: "Thank you. Your report was sent to the administrator." }); setMessage(""); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "Network problem. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="report-h" data-testid="report-box">
      <h2 id="report-h" className="mb-1 text-sm font-semibold">Report a problem or ask for a change</h2>
      <p className="mb-4 text-xs text-muted">Tell the administrator about anything in this app that is broken, confusing, or that you would like changed.</p>
      <form onSubmit={(e) => void send(e)} className="space-y-3">
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">What is it about?</legend>
          <label className="flex items-center gap-2"><input type="radio" name="kind" checked={kind === "BUG"} onChange={() => setKind("BUG")} /> Something is broken</label>
          <label className="flex items-center gap-2"><input type="radio" name="kind" checked={kind === "CHANGE"} onChange={() => setKind("CHANGE")} /> I want a change</label>
        </fieldset>
        <label className="block text-sm"><span className="sr-only">Your message</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={3} placeholder="What happened, or what would you like to be different?" className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-accent" />
        </label>
        <button type="submit" disabled={busy} className="h-10 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white hover:brightness-90 disabled:opacity-50">{busy ? "Sending…" : "Send report"}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-xs ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      </form>
      {reports.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Your recent reports</h3>
          <ul className="space-y-2 text-sm" data-testid="my-reports">
            {reports.map((r) => (
              <li key={r.id} className="rounded-xl border border-line p-3">
                <p className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium">{r.kind === "BUG" ? "Problem" : "Change"} · {r.createdAt.slice(0, 10)}</span><span className="rounded-full bg-bg-warm px-2.5 py-0.5 text-xs font-medium">{STATUS[r.status]}</span></p>
                <p className="mt-1 whitespace-pre-wrap break-words">{r.message}</p>
                {r.adminNote && <p className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-xs text-accent-ink">Administrator: {r.adminNote}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
