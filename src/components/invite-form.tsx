"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";

export function InviteForm() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string; link?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    const res = await fetch("/api/admin/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      setMsg({ ok: true, text: "Invitation created. Share this link privately — it is shown only once and expires in 72 hours.", link: `${location.origin}${data.inviteLink}` });
      form.reset();
    } else setMsg({ ok: false, text: data.error ?? "Failed" });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field name="email" type="email" label="Administrator email" required />
      <Button type="submit" disabled={busy}>Invite administrator</Button>
      {msg && (
        <div role="status" className={msg.ok ? "rounded-lg bg-green-50 p-3 text-sm text-ok" : "rounded-lg bg-red-50 p-3 text-sm text-danger"}>
          {msg.text}
          {msg.link && <code className="mt-2 block break-all rounded bg-white p-2 text-xs text-ink">{msg.link}</code>}
        </div>
      )}
    </form>
  );
}
