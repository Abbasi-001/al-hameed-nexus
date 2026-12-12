import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { getProjectWorkspace, projectTeam } from "@/server/projects";
import { db } from "@/lib/db";
import { can } from "@/lib/rbac";
import { formatMoney, toMinor } from "@/lib/money";
import { DataForm } from "@/components/data-form";
import { ActionButton } from "@/components/action-button";
import { projectFields } from "@/components/field-sets";
import { Stat, Empty } from "@/components/ui";
import { FilesTab, FinanceTab, LabourTab, MaterialsTab, SiteTab, TasksTab } from "./tab-views";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview", perm: "projects.view" },
  { key: "tasks", label: "Tasks", perm: "tasks.manage" },
  { key: "materials", label: "Materials", perm: "inventory.manage" },
  { key: "labour", label: "Labour", perm: "worksheets.review" },
  { key: "finance", label: "Finance", perm: "finance.view" },
  { key: "files", label: "Files & photos", perm: "documents.manage" },
  { key: "site", label: "Site activity", perm: "site.view" },
] as const;

export default async function ProjectWorkspace({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser("projects.view");
  const { id } = await params;
  const { tab: tabParam } = await searchParams;
  const ws = await getProjectWorkspace(user, id);
  if (!ws) notFound();
  const { project: p, financials: f } = ws;
  const team = await projectTeam(user, id);
  const manage = can(user.role, "projects.manage");
  const clients = manage ? await db.client.findMany({ select: { id: true, fullName: true, code: true }, orderBy: { fullName: "asc" }, take: 500 }) : [];
  const money = (v: string) => formatMoney(toMinor(v));
  const tabs = TABS.filter((x) => can(user.role, x.perm));
  const tab = tabs.find((x) => x.key === tabParam)?.key ?? "overview";

  return (
    <div className="fade-in mx-auto max-w-5xl space-y-8">
      <header>
        <p className="text-xs text-muted">{p.code}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
        <p className="text-sm text-muted">{[p.client ? <Link key="c" href={`/dashboard/clients/${p.client.id}`} className="hover:text-accent-ink">{p.client.fullName}</Link> : "No client", p.siteLocation, p.status.replace("_", " ")].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Progress" value={`${p.progressPct}%`} sub="From approved milestones" />
        <Stat label="Contract value" value={money(f.contractValue)} />
        <Stat label="Budget" value={money(f.budget)} sub={f.budgetUsedPct === null ? "No budget set" : `${f.budgetUsedPct}% used${f.overBudget ? " — OVER BUDGET" : ""}`} />
        <Stat label="Profit (posted)" value={money(f.profit)} sub={`Income ${money(f.income)} · Expense ${money(f.expense)}`} />
      </section>
      <div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent transition-all" style={{ width: `${p.progressPct}%` }} /></div>

      <nav aria-label="Project sections" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line pb-px">
        {tabs.map((x) => <Link key={x.key} href={`/dashboard/projects/${p.id}?tab=${x.key}`} aria-current={x.key === tab ? "page" : undefined} className={`whitespace-nowrap rounded-t-lg px-3 py-2 text-sm ${x.key === tab ? "border-b-2 border-accent font-medium text-accent-ink" : "text-muted hover:text-accent-ink"}`}>{x.label}</Link>)}
      </nav>

      {tab === "tasks" && <TasksTab user={user} projectId={p.id} />}
      {tab === "materials" && <MaterialsTab user={user} projectId={p.id} />}
      {tab === "labour" && <LabourTab user={user} projectId={p.id} />}
      {tab === "finance" && <FinanceTab user={user} projectId={p.id} />}
      {tab === "files" && <FilesTab user={user} projectId={p.id} />}
      {tab === "site" && <SiteTab user={user} projectId={p.id} />}

      {tab === "overview" && <>
      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Milestones</h2>
        {p.milestones.length === 0 ? <Empty title="No milestones">Add milestones with weights. Progress = approved weight ÷ total weight.</Empty> : (
          <ul className="divide-y divide-line text-sm">
            {p.milestones.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                <span><span className="font-medium">{m.title}</span> <span className="text-muted">· weight {m.weight}</span></span>
                {m.status === "APPROVED" ? <span className="text-xs text-ok">Approved {m.approvedAt?.toISOString().slice(0, 10)}</span> : manage ? <ActionButton endpoint={`/api/milestones/${m.id}/approve`} confirm={`Approve “${m.title}”? This raises project progress and is recorded permanently.`}>Approve</ActionButton> : <span className="text-xs text-muted">Planned</span>}
              </li>
            ))}
          </ul>
        )}
        {manage && <div className="mt-5 border-t border-line pt-4"><DataForm endpoint={`/api/projects/${p.id}/milestones`} fields={[{ name: "title", label: "Milestone", required: true }, { name: "weight", label: "Weight (1–100)", type: "number", defaultValue: 1 }]} submit="Add milestone" reset /></div>}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Team</h2>
        {team.team.length === 0 ? <Empty title="No employees assigned">Assign active employees to this project.</Empty> : (
          <ul className="divide-y divide-line text-sm">
            {team.team.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                <span><span className="font-medium">{a.employee.name}</span> <span className="text-muted">· {a.employee.code}{a.role || a.employee.position ? ` · ${a.role ?? a.employee.position}` : ""} · since {a.assignedAt.toISOString().slice(0, 10)}</span></span>
                {manage && <ActionButton endpoint={`/api/projects/${p.id}/team`} method="DELETE" body={{ employeeId: a.employeeId }} confirm={`Remove ${a.employee.name} from this project?`}>Remove</ActionButton>}
              </li>
            ))}
          </ul>
        )}
        {manage && team.candidates.length > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <DataForm endpoint={`/api/projects/${p.id}/team`} fields={[{ name: "employeeId", label: "Employee", type: "select", required: true, options: team.candidates.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` })) }, { name: "role", label: "Role on this project (optional)" }]} submit="Assign" reset />
          </div>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Progress history</h2>
        <ul className="space-y-1.5 text-sm">
          {p.history.map((h) => <li key={h.id} className="flex justify-between gap-3"><span>{h.reason}</span><span className="shrink-0 text-muted tabular-nums">{h.pct}% · {h.at.toISOString().slice(0, 10)}</span></li>)}
        </ul>
      </section>

      {manage && (
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-semibold">Edit project</h2>
          <DataForm endpoint={`/api/projects/${p.id}`} method="PATCH" fields={projectFields(clients, p)} submit="Save changes" />
        </section>
      )}
      </>}
    </div>
  );
}
