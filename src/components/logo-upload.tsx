"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function LogoUpload({ hasLogo }: { hasLogo: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0); // cache-buster after a new upload
  return (
    <div className="flex items-center gap-4">
      <div className="grid h-16 w-40 place-items-center overflow-hidden rounded-xl border border-dashed border-line bg-bg-warm">
        {hasLogo ? <img src={`/api/company/logo?v=${version}`} alt="Company logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">No logo yet</span>}
      </div>
      <div className="text-sm">
        <label className="cursor-pointer font-medium text-accent-ink hover:underline focus-within:underline focus-within:outline focus-within:outline-2 focus-within:outline-accent">
          {busy ? "Uploading…" : "Upload logo"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={async (e) => {
              const input = e.currentTarget;
              const f = input.files?.[0];
              if (!f) return;
              if (f.size > 2 * 1024 * 1024) { setMsg({ text: "Logo must be 2 MB or smaller", ok: false }); input.value = ""; return; }
              setBusy(true);
              setMsg(null);
              try {
                const fd = new FormData();
                fd.set("logo", f);
                const res = await fetch("/api/company/logo", { method: "POST", body: fd });
                const data = await res.json().catch(() => ({}));
                const ok = res.ok && data.ok !== false;
                setMsg({ text: ok ? "Logo saved" : data.error ?? "Upload failed", ok });
                if (ok) { setVersion((v) => v + 1); router.refresh(); }
              } catch {
                setMsg({ text: "Cannot reach the NEXUS server. Logo not saved.", ok: false });
              } finally {
                setBusy(false);
                input.value = "";
              }
            }}
          />
        </label>
        <p className="text-xs text-muted">PNG, JPEG or WebP, max 2 MB. Use your original company logo.</p>
        {msg && <p className={msg.ok ? "text-xs text-ok" : "text-xs text-danger"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      </div>
    </div>
  );
}
