"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

/** One-click POST (approve, skip step, …) then refresh. Errors are shown inline. */
export function ActionButton({ endpoint, method = "POST", body, children, variant = "ghost", confirm }: {
  endpoint: string; method?: "POST" | "PATCH" | "DELETE"; body?: Record<string, unknown>; children: React.ReactNode; variant?: "primary" | "ghost"; confirm?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant={variant}
        disabled={busy}
        className="h-8 px-3 text-xs"
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setErr(null);
          try {
            const res = await fetch(endpoint, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
            if (!res.ok) setErr((await res.json().catch(() => ({}))).error ?? "Failed");
            else router.refresh();
          } catch {
            setErr("Cannot reach the NEXUS server. Nothing was changed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
      </Button>
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </span>
  );
}
