import Link from "next/link";
import { requireUser } from "@/server/http";
import { can } from "@/lib/rbac";
import { adminThreads, parseThread } from "@/server/chat";
import { ChatPanel } from "@/components/chat-panel";

export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ with?: string }> }) {
  const user = await requireUser("chat.use");
  const people = await adminThreads(user);
  const raw = parseThread((await searchParams).with);
  const current = raw ? people.find((p) => p.id === raw) ?? null : null;
  const item = (href: string, active: boolean, label: string, sub: string | null) => (
    <Link href={href} aria-current={active ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-sm transition ${active ? "bg-accent-ink text-white" : "hover:bg-bg-warm"}`}>
      <span className="block truncate font-medium">{label}</span>
      {sub && <span className={`block truncate text-xs ${active ? "text-white/80" : "text-muted"}`}>{sub}</span>}
    </Link>
  );
  return (
    <div className="fade-in mx-auto max-w-5xl space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Chat</h1>
        <p className="text-sm text-muted">The team room is for everyone. Each employee also has a private conversation with the administrators: every administrator sees it and can answer.</p>
      </header>
      <div className="grid gap-4 md:grid-cols-[15rem_1fr]">
        <nav aria-label="Conversations" className="card max-h-[70vh] overflow-y-auto p-2" data-testid="chat-people">
          <ul className="space-y-1">
            <li>{item("/dashboard/chat", !current, "Team room", "Everyone")}</li>
            <li className="px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">Private with employees</li>
            {people.length === 0 && <li className="px-3 py-2 text-xs text-muted">No active employees yet.</li>}
            {people.map((p) => <li key={p.id}>{item(`/dashboard/chat?with=${p.id}`, current?.id === p.id, p.name, p.lastAt ? `Last message ${p.lastAt.slice(0, 10)}` : `@${p.username}`)}</li>)}
          </ul>
        </nav>
        {current ? (
          <ChatPanel key={current.id} thread={current.id} canModerate={can(user.role, "chat.moderate")} title={`Private: ${current.name}`} subtitle="Only this employee and the administrators can read this." />
        ) : (
          <ChatPanel key="team" canModerate={can(user.role, "chat.moderate")} />
        )}
      </div>
    </div>
  );
}
