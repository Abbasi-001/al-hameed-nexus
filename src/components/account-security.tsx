"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";

async function call(url: string, method: string, body: unknown) {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true as const, data } : { ok: false as const, error: [data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Failed" };
  } catch {
    return { ok: false as const, error: "Cannot reach the NEXUS server. Nothing was changed." };
  }
}

/** Change/verify the sign-in email: current password + a code sent to the NEW address. */
export function EmailForm({ email, verified }: { email: string; verified: boolean }) {
  const [step, setStep] = useState<"start" | "code">("start");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form));
    setBusy(true);
    const r = step === "start" ? await call("/api/account/email", "POST", f) : await call("/api/account/email", "PUT", f);
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    if (step === "start") { setStep("code"); setMsg({ ok: true, text: "We sent a code to that address. Enter it below." }); }
    else { setStep("start"); form.reset(); setMsg({ ok: true, text: "Email confirmed. Reload the page to see it." }); }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm">Current address: <b>{email}</b> {verified ? <span className="text-ok">(verified)</span> : <span className="text-danger">(not verified)</span>}</p>
      {step === "start" ? (
        <>
          <Field name="email" type="email" label={verified ? "New email address" : "Email address to verify (type it again, or a new one)"} defaultValue={verified ? "" : email} required />
          <Field name="currentPassword" type="password" label="Current password" autoComplete="current-password" required />
        </>
      ) : <Field name="code" label="6-digit code from the new inbox" autoComplete="one-time-code" required />}
      <Button type="submit" disabled={busy}>{step === "start" ? "Send confirmation code" : "Confirm address"}</Button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-ok" : "text-sm text-danger"}>{msg.text}</p>}
    </form>
  );
}

export function TwoFactorForm({ enabled, canEnable }: { enabled: boolean; canEnable: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    const r = await call("/api/account/two-factor", "POST", { enabled: !enabled, currentPassword: f.currentPassword });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: enabled ? "Two-step sign-in turned off. Reload to see it." : "Two-step sign-in turned on. Reload to see it." } : { ok: false, text: r.error });
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm">Two-step sign-in is <b>{enabled ? "ON" : "OFF"}</b>. When on, a code emailed to you is needed after your password.</p>
      {!enabled && !canEnable && <p className="text-xs text-muted">Verify your email address first.</p>}
      <Field name="currentPassword" type="password" label="Current password" autoComplete="current-password" required />
      <Button type="submit" disabled={busy || (!enabled && !canEnable)}>{enabled ? "Turn off" : "Turn on"}</Button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-ok" : "text-sm text-danger"}>{msg.text}</p>}
    </form>
  );
}