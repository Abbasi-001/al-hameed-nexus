"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { KIND_LABEL } from "@/lib/site-kinds";

const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";
const newKey = () => crypto.randomUUID();

/** Posts one site update. A fresh request id per fill means a double click or retry records it once. */
export function SiteUpdateForm({ projects }: { projects: { value: string; label: string }[] }) {
  const router = useRouter();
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
      const res = await fetch("/api/site-updates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fd, requestId: key }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: [data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed" });
      else { setMsg({ ok: true, text: "Posted" }); form.reset(); setKey(newKey()); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "Cannot reach the NEXUS server. The update may or may not have been posted; reload the page and check before trying again." });
    } finally {
      setBusy(false);
    }
  }

  if (projects.length === 0) return <p className="text-sm text-muted">No open project to post to.</p>;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Project</span>
          <select name="projectId" required defaultValue={projects[0]!.value} className={input}>{projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Type</span>
          <select name="kind" defaultValue="PROGRESS" className={input}>{Object.entries(KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">What is happening on site?<span className="text-accent-ink"> *</span></span>
          <textarea name="body" required minLength={3} maxLength={2000} rows={3} className="w-full rounded-xl border border-line bg-white p-3 text-sm outline-none transition focus:border-accent" /></label>
      </div>
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Posting…" : "Post update"}</Button>
    </form>
  );
}