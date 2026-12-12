"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export type FieldDef = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "date" | "number" | "textarea" | "select";
  options?: { value: string; label: string }[];
  defaultValue?: string | number | null;
  required?: boolean;
  hint?: string;
  wide?: boolean;
};

const input = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-accent";

/** JSON form -> API. Shows server validation messages; refreshes the page (or navigates) on success. */
export function DataForm({ endpoint, method = "POST", fields, submit, reset, extra }: {
  endpoint: string; method?: "POST" | "PUT" | "PATCH"; fields: FieldDef[]; submit: string; reset?: boolean; extra?: Record<string, unknown>;
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setMsg(null);
    try {
      const body = { ...Object.fromEntries(new FormData(form)), ...extra };
      const res = await fetch(endpoint, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: [data.error, ...(data.issues ?? [])].filter(Boolean).join(" · ") || "Request failed" });
      else if (data.redirect) router.push(data.redirect);
      else {
        setMsg({ ok: true, text: "Saved" });
        if (reset) form.reset();
        router.refresh();
      }
    } catch {
      setMsg({ ok: false, text: "Cannot reach the NEXUS server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <label key={f.name} className={`block text-sm ${f.wide || f.type === "textarea" ? "sm:col-span-2" : ""}`}>
            <span className="mb-1.5 block font-medium">{f.label}{f.required && <span className="text-accent-ink"> *</span>}</span>
            {f.type === "textarea" ? (
              <textarea name={f.name} defaultValue={f.defaultValue ?? ""} required={f.required} rows={3} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-accent" />
            ) : f.type === "select" ? (
              <select name={f.name} defaultValue={f.defaultValue ?? ""} required={f.required} className={input}>
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input name={f.name} type={f.type ?? "text"} defaultValue={f.defaultValue ?? ""} required={f.required} step={f.type === "number" ? "any" : undefined} className={input} />
            )}
            {f.hint && <span className="mt-1 block text-xs text-muted">{f.hint}</span>}
          </label>
        ))}
      </div>
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-ok" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : submit}</Button>
    </form>
  );
}
