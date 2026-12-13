import { requireUser } from "@/server/http";
import { KIND_INFO, KINDS, listProviders } from "@/server/ai-providers";
import { AddProviderForm, ProviderRowActions } from "@/components/ai-provider-actions";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AiSettings() {
  const user = await requireUser("ai.configure");
  const providers = await listProviders(user);
  const hasDefault = providers.some((p) => p.isDefault && p.enabled);
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <header><h1 className="text-2xl font-semibold tracking-tight">AI providers</h1><p className="text-sm text-muted">Connect the AI services NEXUS may use. Keys are encrypted (AES-256-GCM) with a key that is not stored in the database, are shown only as a masked hint, and are used only on the server.</p></header>

      {!hasDefault && <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">No active default provider. AI features stay off until you add one, test it and make it the default.</p>}

      <section className="card divide-y divide-line">
        {providers.length === 0 ? <div className="p-5"><Empty title="No providers yet">Add your first provider below.</Empty></div> : providers.map((p) => (
          <article key={p.id} className="flex flex-wrap items-start justify-between gap-4 p-4 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{p.label} {p.isDefault && <span className="ml-1 rounded-full bg-accent/10 px-2 py-0.5 text-xs text-accent-ink">Default</span>} {!p.enabled && <span className="ml-1 rounded-full bg-bg-warm px-2 py-0.5 text-xs text-muted">Disabled</span>}</p>
              <p className="text-xs text-muted">{KIND_INFO[p.kind].label} · {p.model}{p.baseUrl ? ` · ${p.baseUrl}` : ""}</p>
              <p className="mt-1 font-mono text-xs text-muted">Key: {p.keyHint}</p>
              <p className="mt-1 text-xs">
                {p.lastTestAt ? (p.lastTestOk ? <span className="text-ok">Last test OK · {p.lastTestAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span> : <span className="text-danger">Last test failed: {p.lastTestError}</span>) : <span className="text-muted">Not tested yet</span>}
                <span className="text-muted"> · {p.calls24h} calls in 24 h{p.dailyCallLimit ? ` / limit ${p.dailyCallLimit}` : ""}</span>
              </p>
            </div>
            <ProviderRowActions id={p.id} enabled={p.enabled} isDefault={p.isDefault} model={p.model} />
          </article>
        ))}
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold">Add a provider</h2>
        <AddProviderForm kinds={KINDS.map((k) => ({ value: k, label: KIND_INFO[k].label, model: KIND_INFO[k].defaultModel, hint: KIND_INFO[k].hint }))} />
      </section>

      <section className="card p-5 text-sm text-muted">
        <p>Only metadata about each AI call is recorded (time, size, success) — never your prompts or the answers. If you lose <code>NEXUS_ENCRYPTION_KEY</code>, saved provider keys become unreadable and must be entered again.</p>
      </section>
    </div>
  );
}
