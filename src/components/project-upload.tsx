"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Shown only to employees holding the upload grant; the server checks grant + assignment again. */
export function ProjectUpload({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      setBusy(true);
      setErr(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/files`, { method: "POST", body: new FormData(form) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) setErr(data.error ?? "Upload failed");
        else { form.reset(); router.refresh(); }
      } catch { setErr("Cannot reach the NEXUS server."); } finally { setBusy(false); }
    }}>
      <input name="file" type="file" required className="text-xs" />
      <button disabled={busy} className="h-9 rounded-xl border border-line bg-white px-3 text-xs hover:bg-bg-warm disabled:opacity-50">{busy ? "Uploading…" : "Upload file"}</button>
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </form>
  );
}
