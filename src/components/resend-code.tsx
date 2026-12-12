"use client";

import { useState } from "react";

export function ResendCode({ challengeId }: { challengeId: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  async function resend() {
    setMsg(null);
    try {
      const res = await fetch("/api/auth/2fa/resend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challengeId }) });
      setMsg(res.ok ? "A new code was sent. The old one no longer works." : (await res.json().catch(() => ({}))).error ?? "Could not resend");
    } catch {
      setMsg("Cannot reach the NEXUS server.");
    }
  }
  return (
    <div className="mt-4 text-center text-sm">
      <button type="button" onClick={resend} className="font-medium text-accent-ink hover:underline">Send a new code</button>
      {msg && <p role="status" className="mt-2 text-muted">{msg}</p>}
    </div>
  );
}