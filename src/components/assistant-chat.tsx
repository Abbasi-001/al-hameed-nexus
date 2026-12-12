"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui";

interface Msg { role: "user" | "assistant"; text: string }
const input = "w-full rounded-xl border border-line bg-white p-3 text-sm outline-none transition focus:border-accent";

/** The conversation lives only in this page's memory: nothing is saved, and a reload starts fresh. Replies are shown as plain text. */
export function AssistantChat({ provider }: { provider: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [question, setQuestion] = useState("");
  const [includeData, setIncludeData] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, includeData, history: msgs.slice(-6) }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError([data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed");
      else {
        setMsgs((m) => [...m, { role: "user", text: q }, { role: "assistant", text: data.text }]);
        setShared(data.snapshot ?? null);
        setQuestion("");
        setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
      }
    } catch {
      setError("Cannot reach the NEXUS server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-bg-warm p-3 text-xs text-muted">Your question{includeData ? " and a summary of company figures (project codes, names and money totals, counts, low-stock material names). Project names are sent as written, so if a project is named after a client, that name is shared. No client or employee records, contacts, bank details, notes or documents are sent" : ""} are sent to <strong>{provider}</strong>. Answers can be wrong: check important numbers in Finance → Reports. The assistant cannot change anything in NEXUS, and nothing from this chat is saved.</p>
      <div className="card min-h-48 space-y-3 p-4" aria-live="polite">
        {msgs.length === 0 && <p className="text-sm text-muted">Ask about your projects, receivables, tasks, leads or stock. Example: “Which projects are over budget and how much is still to be received?”</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-auto max-w-[85%] rounded-2xl bg-accent-ink px-4 py-2 text-sm text-white" : "mr-auto max-w-[85%] rounded-2xl bg-bg-warm px-4 py-2 text-sm"}>
            <span className="sr-only">{m.role === "user" ? "You: " : "Assistant: "}</span><span className="whitespace-pre-wrap">{m.text}</span>
          </div>
        ))}
        {busy && <p className="text-sm text-muted">Thinking…</p>}
        <div ref={end} />
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      <form onSubmit={send} className="space-y-3">
        <label className="block text-sm"><span className="sr-only">Your question</span><textarea value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000} rows={3} placeholder="Type your question (English, Urdu or Roman Urdu)" className={input} /></label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeData} onChange={(e) => setIncludeData(e.target.checked)} /> Include company summary</label>
          <div className="flex gap-2">
            {msgs.length > 0 && <button type="button" onClick={() => { setMsgs([]); setShared(null); }} className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">New chat</button>}
            <Button type="submit" disabled={busy || question.trim().length < 2}>{busy ? "Sending…" : "Ask"}</Button>
          </div>
        </div>
      </form>
      {shared && <details className="card p-4 text-xs"><summary className="cursor-pointer font-medium">What was shared with the provider in the last question</summary><pre className="mt-3 whitespace-pre-wrap text-muted">{shared}</pre></details>}
    </div>
  );
}