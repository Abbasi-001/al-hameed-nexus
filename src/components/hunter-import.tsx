"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

type Row = { line: number; name: string; company: string; phone: string; email: string; state: string; reason?: string; score: number; scoreWhy?: string };
type Preview = { total: number; ignoredColumns: string[]; counts: { new: number; duplicateExisting: number; duplicateInFile: number; invalid: number }; rows: Row[] };

const STATE_LABEL: Record<string, string> = { NEW: "New", DUPLICATE_EXISTING: "Already in NEXUS", DUPLICATE_IN_FILE: "Repeated in list", INVALID: "Invalid" };
const SAMPLE = "name,company,phone,email,city,interest,value\nAli Raza,Raza Builders,0300-1234567,ali@example.com,Lahore,Commercial plaza,25000000";

export function HunterImport() {
  const router = useRouter();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function call(path: "preview" | "import") {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/client-hunter/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv }) });
      const j = await res.json();
      if (!res.ok) { setMsg({ ok: false, text: j.error ?? "Something went wrong" }); return; }
      if (path === "preview") setPreview(j as Preview);
      else { setMsg({ ok: true, text: `${j.created} lead(s) created.` }); setPreview(j.preview); router.refresh(); }
    } catch { setMsg({ ok: false, text: "Network error. Try again." }); } finally { setBusy(false); }
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 200_000) { setMsg({ ok: false, text: "File is too large (200 KB max)." }); return; }
    setCsv(await f.text()); setPreview(null); setMsg(null);
  }

  return (
    <div className="space-y-4">
      <label data-tour="paste" className="block text-sm">Paste prospects (first line = column names; a <b>name</b> column is required)
        <textarea value={csv} onChange={(e) => { setCsv(e.target.value); setPreview(null); }} rows={7} placeholder={SAMPLE} className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 font-mono text-xs outline-none focus:border-accent" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <label data-tour="file" className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Choose .csv file<input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} /></label>
        <button data-tour="check" type="button" disabled={busy || !csv.trim()} onClick={() => call("preview")} className="h-10 rounded-xl bg-accent-ink px-4 text-sm font-medium text-white disabled:opacity-50">Check list</button>
        {preview && preview.counts.new > 0 && <button data-tour="import" type="button" disabled={busy} onClick={() => call("import")} className="h-10 rounded-xl border border-accent px-4 text-sm font-medium text-accent-ink hover:bg-bg-warm disabled:opacity-50">Import {preview.counts.new} new lead(s)</button>}
      </div>
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      {preview && (
        <div className="space-y-3">
          <p data-tour="results" className="text-sm">{preview.total} row(s): <b>{preview.counts.new}</b> new · {preview.counts.duplicateExisting} already in NEXUS · {preview.counts.duplicateInFile} repeated in list · {preview.counts.invalid} invalid{preview.ignoredColumns.length ? <span className="text-muted"> · ignored columns: {preview.ignoredColumns.join(", ")}</span> : null}</p>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-3">Line</th><th scope="col" className="p-3">Prospect</th><th scope="col" className="p-3">Contact</th><th scope="col" data-tour="score" className="p-3">Score</th><th scope="col" className="p-3">Result</th></tr></thead>
              <tbody>{preview.rows.slice(0, 300).map((r) => (
                <tr key={r.line} className="border-b border-line last:border-0">
                  <td className="p-3 tabular-nums text-muted">{r.line}</td>
                  <td className="p-3"><div className="font-medium">{r.name || "—"}</div><div className="text-xs text-muted">{r.company}</div></td>
                  <td className="p-3 text-xs text-muted">{[r.phone, r.email].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="p-3 tabular-nums">{r.score}{r.scoreWhy ? <div className="max-w-40 text-xs font-normal text-muted">{r.scoreWhy}</div> : null}</td>
                  <td className="p-3"><span className={r.state === "NEW" ? "text-ok" : r.state === "INVALID" ? "text-danger" : "text-muted"}>{STATE_LABEL[r.state] ?? r.state}</span>{r.reason ? <div className="text-xs text-muted">{r.reason}</div> : null}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}