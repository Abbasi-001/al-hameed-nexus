"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";

const MAX = 2 * 1024 * 1024;

export function AvatarUpload({ name, version }: { name: string; version: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(method: "POST" | "DELETE", file?: File) {
    setBusy(true);
    setMsg(null);
    try {
      const body = file ? (() => { const f = new FormData(); f.append("avatar", file); return f; })() : undefined;
      const res = await fetch("/api/account/avatar", { method, body });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || j.ok === false) setMsg({ ok: false, text: j.error ?? "Could not save the picture." });
      else { setMsg({ ok: true, text: method === "DELETE" ? "Picture removed." : "Picture saved." }); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "Network problem. Please try again." });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  function onPick(f: File | undefined) {
    if (!f) return;
    if (f.size > MAX) return setMsg({ ok: false, text: "The picture is larger than 2 MB." });
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setMsg({ ok: false, text: "Use a PNG, JPEG or WebP picture." });
    void send("POST", f);
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={name} version={version} size={72} />
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className={`inline-flex h-10 cursor-pointer items-center rounded-xl bg-accent-ink px-4 text-sm font-medium text-white ${busy ? "pointer-events-none opacity-50" : "hover:brightness-90"}`}>
            {version ? "Change picture" : "Upload picture"}
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => onPick(e.target.files?.[0])} disabled={busy} data-testid="avatar-input" />
          </label>
          {version && <button type="button" disabled={busy} onClick={() => void send("DELETE")} className="h-10 rounded-xl border border-line px-4 text-sm font-medium hover:bg-bg-warm disabled:opacity-50">Remove</button>}
        </div>
        <p className="text-xs text-muted">PNG, JPEG or WebP, up to 2 MB. Only you and the pages you open see it.</p>
        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-xs ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
