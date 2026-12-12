"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field } from "@/components/ui";

type FieldDef = { name: string; label: string; type?: string; autoComplete?: string; hint?: string };

/** Generic JSON form used by setup / login / accept-invite. */
export function AuthForm({ endpoint, fields, submit, extra, successMessage }: { endpoint: string; fields: FieldDef[]; submit: string; extra?: Record<string, string>; successMessage?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...Object.fromEntries(new FormData(e.currentTarget)), ...extra };
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError([data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed");
      } else if (successMessage) {
        setDone(true);
      } else {
        router.replace(data.redirect ?? "/dashboard");
        router.refresh();
      }
    } catch {
      setError("Cannot reach the NEXUS server. Check that it is running.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-ok">{successMessage}</p>;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {fields.map((f) => (
        <Field key={f.name} name={f.name} label={f.label} type={f.type ?? "text"} autoComplete={f.autoComplete} hint={f.hint} required />
      ))}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? "Please wait…" : submit}</Button>
    </form>
  );
}
