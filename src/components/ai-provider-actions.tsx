"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";

export function AddProviderForm({ kinds }: { kinds: { value: string; label: string; model: string; hint: string }[] }) {
  const router = useRouter();
  const [kind, setKind] = useState(kinds[0]?.value ?? "GEMINI");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const info = kinds.find((k) => k.value === kind);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/ai/providers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: [j.error, ...(j.issues ?? [])].filter(Boolean).join(" · ") || "Failed" });
      else {
        form.reset(); // clears the key from the form immediately
        setMsg({ ok: true, text: "Provider saved. The key is encrypted and will not be shown again. Use Test to check it." });
        router.refresh();
      }
    } catch {
      setMsg({ ok: false, text: "Cannot reach the NEXUS server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" autoComplete="off">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Provider</span>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input}>{kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Name</span><input name="label" required minLength={2} placeholder="e.g. Gemini (office)" className={input} /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Model</span><input key={kind} name="model" required defaultValue={info?.model} className={input} /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Daily call limit (optional)</span><input name="dailyCallLimit" inputMode="numeric" placeholder="e.g. 200" className={input} /></label>
        {kind === "OPENAI_COMPATIBLE" && <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">Base URL</span><input name="baseUrl" required placeholder="https://openrouter.ai/api" className={input} /></label>}
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">API key</span>
          <input name="apiKey" type="password" required autoComplete="new-password" spellCheck={false} className={input} />
          <span className="mt-1 block text-xs text-muted">{info?.hint}. Paste it only here, never in chat or email. It is encrypted before it is saved.</span></label>
      </div>
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save provider"}</Button>
    </form>
  );
}

export function ProviderRowActions({ id, enabled, isDefault, model }: { id: string; enabled: boolean; isDefault: boolean; model: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rotate, setRotate] = useState(false);

  async function call(label: string, url: string, method: string, body: unknown = {}) {
    setBusy(label);
    setMsg(null);
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = await res?.json().catch(() => ({}));
    setBusy(null);
    if (!res?.ok) setMsg({ ok: false, text: j?.error ?? "Failed" });
    else {
      if (label === "test") setMsg(j.ok ? { ok: true, text: `Connected (${j.latencyMs} ms)` } : { ok: false, text: j.error ?? "Test failed" });
      router.refresh();
    }
  }
  const b = "h-8 px-3 text-xs";
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-1">
        <Button type="button" variant="ghost" className={b} disabled={!!busy} onClick={() => call("test", `/api/ai/providers/${id}/test`, "POST")}>{busy === "test" ? "Testing…" : "Test"}</Button>
        {!isDefault && enabled && <Button type="button" variant="ghost" className={b} disabled={!!busy} onClick={() => call("default", `/api/ai/providers/${id}/default`, "POST")}>Make default</Button>}
        <Button type="button" variant="ghost" className={b} disabled={!!busy} onClick={() => call("toggle", `/api/ai/providers/${id}`, "PATCH", { enabled: !enabled })}>{enabled ? "Disable" : "Enable"}</Button>
        <Button type="button" variant="ghost" className={b} disabled={!!busy} onClick={() => { const next = window.prompt("Model name (exactly as the provider lists it)", model)?.trim(); if (next && next !== model) void call("model", `/api/ai/providers/${id}`, "PATCH", { model: next }); }}>Change model</Button>
        <Button type="button" variant="ghost" className={b} onClick={() => setRotate((v) => !v)}>Change key</Button>
        <Button type="button" variant="ghost" className={`${b} text-danger`} disabled={!!busy} onClick={() => { if (window.confirm("Delete this provider and its usage history?")) void call("delete", `/api/ai/providers/${id}`, "DELETE"); }}>Delete</Button>
      </div>
      {rotate && (
        <form
          autoComplete="off"
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const apiKey = String(new FormData(form).get("apiKey") ?? "");
            await call("key", `/api/ai/providers/${id}/key`, "POST", { apiKey });
            form.reset();
            setRotate(false);
          }}
        >
          <input name="apiKey" type="password" required autoComplete="new-password" placeholder="New API key" className="h-8 w-56 rounded-xl border border-line px-3 text-xs outline-none focus:border-accent" />
          <Button type="submit" className={b} disabled={!!busy}>Save</Button>
        </form>
      )}
      {msg && <span className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</span>}
    </div>
  );
}
