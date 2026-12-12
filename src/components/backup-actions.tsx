"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function BackupNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-2">
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            const res = await fetch("/api/backups", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
            const j = await res.json().catch(() => ({}));
            setMsg(res.ok ? { ok: true, text: `Backup created: ${j.name}` } : { ok: false, text: j.error ?? "Backup failed" });
            if (res.ok) router.refresh();
          } catch {
            setMsg({ ok: false, text: "Cannot reach the NEXUS server." });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Backing up… (do not close this page)" : "Back up now"}
      </Button>
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
    </div>
  );
}

export function VerifyBackupButton({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        className="h-8 px-3 text-xs"
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const res = await fetch(`/api/backups/${name}/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
          const j = await res?.json().catch(() => ({}));
          setBusy(false);
          setMsg(res?.ok ? { ok: true, text: `OK · ${j.rows} rows · ${j.files} files` } : { ok: false, text: j?.error ?? "Verification failed" });
        }}
      >
        {busy ? "Checking…" : "Verify"}
      </Button>
      {msg && <span className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</span>}
    </span>
  );
}
