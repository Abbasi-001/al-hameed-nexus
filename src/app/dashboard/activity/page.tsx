import { requireUser } from "@/server/http";
import { listFeed, postableProjects, SITE_KINDS } from "@/server/site-updates";
import { SiteUpdateForm } from "@/components/site-update-form";
import { KIND_LABEL } from "@/lib/site-kinds";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
type SP = { project?: string; kind?: string };
const TONE: Record<string, string> = { PROGRESS: "bg-bg-warm text-muted", ISSUE: "bg-amber-50 text-amber-700", DELIVERY: "bg-green-50 text-ok", SAFETY: "bg-red-50 text-danger" };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("site.view");
  const sp = await searchParams;
  const [rows, projects] = await Promise.all([listFeed(user, { projectId: sp.project, kind: sp.kind }), postableProjects(user)]);
  const opts = projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <header><h1 className="text-2xl font-semibold tracking-tight">Site activity</h1><p className="text-sm text-muted">Updates from site teams, newest first. Entries cannot be edited or deleted; a correction is a new entry.</p></header>
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Post an update</h2><SiteUpdateForm projects={opts} /></section>
      <form className="flex flex-wrap items-center gap-3" role="search">
        <select name="project" defaultValue={sp.project ?? ""} className="h-10 rounded-xl border border-line bg-white px-3 text-sm"><option value="">All projects</option>{opts.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
        <select name="kind" defaultValue={sp.kind ?? ""} className="h-10 rounded-xl border border-line bg-white px-3 text-sm"><option value="">All types</option>{SITE_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>
      <section className="card">
        {rows.length === 0 ? <div className="p-5"><Empty title="No updates yet">Site teams post progress, delays, deliveries and safety notes from their portal.</Empty></div> : (
          <ul className="divide-y divide-line text-sm">
            {rows.map((r) => (
              <li key={r.id} className="p-4">
                <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE[r.kind]}`}>{KIND_LABEL[r.kind]}</span><span className="font-medium">{r.project.code} · {r.project.name}</span><span className="text-xs text-muted">{r.author.name} · {r.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span></div>
                <p className="mt-2 whitespace-pre-wrap">{r.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}