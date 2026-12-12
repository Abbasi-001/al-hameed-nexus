"use client";

import { useState } from "react";

/** Issues a one-time temporary password (shown once, never stored). */
export function ResetPasswordButton({ userId, name }: { userId: string; name: string }) {
  const [state, setState] = useState<{ pw?: string; err?: string; busy?: boolean }>({});
  async function reset() {
    if (!window.confirm(`Reset the password of ${name}? They will be signed out everywhere and must choose a new password.`)) return;
    setState({ busy: true });
    try {
      const res = await fetch(`/api/users/${userId}/reset-password`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const data = await res.json().catch(() => ({}));
      setState(res.ok ? { pw: data.temporaryPassword } : { err: data.error ?? "Failed" });
    } catch {
      setState({ err: "Cannot reach the NEXUS server. Nothing was changed." });
    }
  }
  return (
    <div className="space-y-1">
      <button type="button" onClick={reset} disabled={state.busy} className="text-xs font-medium text-accent-ink hover:underline disabled:opacity-50">Reset password</button>
      {state.pw && <div role="status" className="rounded bg-green-50 p-2 text-xs text-ok">Temporary password (shown once — share it privately): <code className="block break-all font-mono text-ink">{state.pw}</code></div>}
      {state.err && <div role="alert" className="text-xs text-danger">{state.err}</div>}
    </div>
  );
}
