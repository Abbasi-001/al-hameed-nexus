"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

type Opt = { value: string; label: string };
const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";

/** Upload one or more files (max 25 MB each). Allowed: PDF, PNG, JPEG, WebP, DOCX, XLSX — verified again on the server by content. */
export function DocumentUpload({ projects, clients, defaults }: { projects: Opt[]; clients: Opt[]; defaults?: { projectId?: string; clientId?: string; entryId?: string; category?: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const files = data.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) return setMsg({ ok: false, text: "Choose at least one file" });
    setBusy(true);
    setMsg(null);
    const results: string[] = [];
    let failed = 0;
    for (const f of files) {
      const one = new FormData();
      for (const [k, v] of data.entries()) if (k !== "file") one.append(k, v);
      one.append("file", f);
      try {
        const res = await fetch("/api/documents", { method: "POST", body: one });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || j.ok === false) { failed++; results.push(`${f.name}: ${j.error ?? "failed"}`); }
      } catch {
        failed++;
        results.push(`${f.name}: server unreachable`);
      }
    }
    setBusy(false);
    setMsg({ ok: failed === 0, text: failed === 0 ? `Uploaded ${files.length} file(s)` : results.join(" · ") });
    if (failed < files.length) { form.reset(); router.refresh(); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">Files</span><input name="file" type="file" multiple required accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,application/pdf,image/png,image/jpeg,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-bg-warm file:px-3 file:py-2" /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Title (optional)</span><input name="title" className={input} placeholder="Defaults to the file name" /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Category</span>
          <select name="category" defaultValue={defaults?.category ?? "GENERAL"} className={input}>
            {["GENERAL", "CONTRACT", "DRAWING", "INVOICE", "RECEIPT", "PHOTO"].map((c) => <option key={c} value={c}>{c[0] + c.slice(1).toLowerCase()}</option>)}
          </select></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Project</span>
          <select name="projectId" defaultValue={defaults?.projectId ?? ""} className={input}><option value="">— none —</option>{projects.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Client</span>
          <select name="clientId" defaultValue={defaults?.clientId ?? ""} className={input}><option value="">— none —</option>{clients.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        {defaults?.entryId && <input type="hidden" name="entryId" value={defaults.entryId} />}
      </div>
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Uploading…" : "Upload"}</Button>
    </form>
  );
}
