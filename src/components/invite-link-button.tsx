"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

/** Creates a one-time login invitation for an employee and shows the link ONCE. */
export function InviteLinkButton({ employeeId, label = "Create login", kind = "employees" }: { employeeId: string; label?: string; kind?: "employees" | "clients" }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        className="h-8 px-3 text-xs"
        onClick={async () => {
          setBusy(true);
          setErr(null);
          const res = await fetch(`/api/${kind}/${employeeId}/invite`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
          const data = await res.json().catch(() => ({}));
          setBusy(false);
          if (!res.ok) setErr(data.error ?? "Failed");
          else setLink(`${location.origin}${data.link}`);
        }}
      >
        {label}
      </Button>
      {err && <span className="text-xs text-danger">{err}</span>}
      {link && (
        <span className="max-w-xs text-left text-xs text-muted">
          Give this link to the {kind === "clients" ? "client" : "employee"} privately. Shown only once; expires in 72 hours.
          <code className="mt-1 block break-all rounded bg-bg-warm p-2 text-ink">{link}</code>
        </span>
      )}
    </span>
  );
}
