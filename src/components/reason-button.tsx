"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

/** Reject / reverse: asks for a reason (kept in the audit trail), then POSTs. */
export function ReasonButton({ endpoint, label, prompt, danger }: { endpoint: string; label: string; prompt: string; danger?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        className={danger ? "h-8 px-3 text-xs text-danger" : "h-8 px-3 text-xs"}
        onClick={async () => {
          const reason = window.prompt(prompt);
          if (reason === null) return; // cancelled
          if (reason.trim().length < 3) { setErr("Please give a reason of at least 3 characters."); return; }
          setBusy(true);
          setErr(null);
          try {
            const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }) });
            if (!res.ok) setErr((await res.json().catch(() => ({}))).error ?? "Failed");
            else router.refresh();
          } catch {
            setErr("Cannot reach the NEXUS server. Nothing was changed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </Button>
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </span>
  );
}
