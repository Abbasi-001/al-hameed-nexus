import Link from "next/link";
import { requireUser } from "@/server/http";
import { assistantStatus } from "@/server/assistant";
import { AssistantChat } from "@/components/assistant-chat";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const user = await requireUser("ai.use");
  const provider = await assistantStatus(user);
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <header><h1 className="text-2xl font-semibold tracking-tight">AI Assistant</h1><p className="text-sm text-muted">Ask questions about your business in plain language.</p></header>
      {provider ? <AssistantChat provider={`${provider.label} (${provider.model})`} /> : (
        <section className="card p-5 text-sm">
          <h2 className="font-semibold">No AI provider is set up yet</h2>
          <p className="mt-2 text-muted">NEXUS works fully without AI. To use the assistant, add your own provider and API key; the key is stored encrypted and never shown again.</p>
          <Link href="/dashboard/ai" className="mt-4 inline-flex h-10 items-center rounded-xl bg-accent-ink px-4 font-medium text-white">Set up an AI provider</Link>
        </section>
      )}
    </div>
  );
}