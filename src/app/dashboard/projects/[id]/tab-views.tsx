import Link from "next/link";
import type { Role } from "@/generated/prisma/client";
import { can } from "@/lib/rbac";
import { formatMoney } from "@/lib/money";
import { listEntries } from "@/server/finance";
import { listTasks } from "@/server/tasks";
import { listDocuments } from "@/server/documents";
import { listFeed, postableProjects } from "@/server/site-updates";
import { hoursLabel, projectLabour, projectStock } from "@/server/project-tabs";
import { fmtQty } from "@/server/inventory";
import { KIND_LABEL } from "@/lib/site-kinds";
import { SiteUpdateForm } from "@/components/site-update-form";
import { StatusBadge } from "@/components/status-badge";
import { Empty } from "@/components/ui";

type User = { id: string; role: Role };
const day = (d: Date) => d.toISOString().slice(0, 10);
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export async function TasksTab({ user, projectId }: { user: User; projectId: string }) {
  const tasks = await listTasks(user, { projectId });
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Tasks ({tasks.length})</h2><Link className="text-xs text-accent-ink hover:underline" href="/dashboard/tasks">All tasks</Link></div>
      {tasks.length === 0 ? <Empty title="No tasks for this project">Create tasks from the Tasks page and pick this project.</Empty> : (
        <ul className="divide-y divide-line text-sm">
          {tasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span><Link href={`/dashboard/tasks/${t.id}`} className="font-medium hover:text-accent-ink">{t.title}</Link> <span className="text-muted">· {t.assignee.name}{t.dueDate ? ` · due ${day(t.dueDate)}` : ""}</span></span>
              <StatusBadge status={t.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export async function MaterialsTab({ user, projectId }: { user: User; projectId: string }) {
  const s = await projectStock(user, projectId);
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Materials issued to this project</h2><Link className="text-xs text-accent-ink hover:underline" href="/dashboard/inventory">Inventory</Link></div>
      {s.totals.length === 0 ? <Empty title="Nothing issued yet">Issue stock to this project from a material page in Inventory.</Empty> : (
        <>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="py-2">Material</th><th scope="col" className="py-2 text-right">Total issued</th><th scope="col" className="py-2 text-right">Movements</th></tr></thead>
            <tbody>{s.totals.map((t) => <tr key={t.material.id} className="border-b border-line last:border-0"><td className="py-2.5"><Link href={`/dashboard/inventory/${t.material.id}`} className="font-medium hover:text-accent-ink">{t.material.name}</Link> <span className="text-muted">{t.material.code}</span></td><td className="py-2.5 text-right tabular-nums">{fmtQty(t.issuedMilli)} {t.material.unit}</td><td className="py-2.5 text-right tabular-nums">{t.movements}</td></tr>)}</tbody>
          </table>
          <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted">Latest issues</h3>
          <ul className="space-y-1 text-sm">{s.recent.map((r) => <li key={r.id} className="flex justify-between gap-3"><span>{r.material.name}{r.note ? <span className="text-muted"> · {r.note}</span> : null}</span><span className="shrink-0 text-muted tabular-nums">{r.issuedLabel} {r.material.unit} · {day(r.createdAt)}</span></li>)}</ul>
        </>
      )}
      <p className="mt-4 text-xs text-muted">Quantities only: stock is not valued and purchases are not posted to the ledger.</p>
    </section>
  );
}

export async function LabourTab({ user, projectId }: { user: User; projectId: string }) {
  const l = await projectLabour(user, projectId);
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Labour (hours from daily reports)</h2><Link className="text-xs text-accent-ink hover:underline" href="/dashboard/worksheets">Worksheets</Link></div>
      {l.people.length === 0 ? <Empty title="No hours reported">Employees pick this project on their daily report; approved hours appear here.</Empty> : (
        <>
          <p className="mb-3 text-sm"><span className="font-semibold">{hoursLabel(l.approvedHundredths)} h</span> approved{l.waitingHundredths ? <span className="text-muted"> · {hoursLabel(l.waitingHundredths)} h waiting for review</span> : null}</p>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="py-2">Employee</th><th scope="col" className="py-2 text-right">Approved</th><th scope="col" className="py-2 text-right">Waiting</th><th scope="col" className="py-2 text-right">Reports</th></tr></thead>
            <tbody>{l.people.map((p) => <tr key={p.code} className="border-b border-line last:border-0"><td className="py-2.5 font-medium">{p.name} <span className="font-normal text-muted">{p.code}</span></td><td className="py-2.5 text-right tabular-nums">{hoursLabel(p.approved)} h</td><td className="py-2.5 text-right tabular-nums">{hoursLabel(p.waiting)} h</td><td className="py-2.5 text-right tabular-nums">{p.days}</td></tr>)}</tbody>
          </table>
        </>
      )}
      <p className="mt-4 text-xs text-muted">Hours only; pay rates and payroll are not part of NEXUS.</p>
    </section>
  );
}

export async function FinanceTab({ user, projectId }: { user: User; projectId: string }) {
  const list = await listEntries(user, { projectId, pageSize: 15 });
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Ledger entries ({list.total})</h2><Link className="text-xs text-accent-ink hover:underline" href={`/dashboard/finance?projectId=${projectId}`}>All entries for this project</Link></div>
      {list.items.length === 0 ? <Empty title="No entries">Record income or expenses against this project in Finance.</Empty> : (
        <ul className="divide-y divide-line text-sm">
          {list.items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span><Link href={`/dashboard/finance/${e.id}`} className="font-medium hover:text-accent-ink">{e.txId}</Link> <span className="text-muted">· {day(e.date)} · {e.description}</span></span>
              <span className="flex items-center gap-3"><span className="tabular-nums">{formatMoney(e.total)}</span><StatusBadge status={e.status} /></span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted">The figures above the tabs count posted entries only; pending entries are listed here until approved.</p>
    </section>
  );
}

export async function FilesTab({ user, projectId }: { user: User; projectId: string }) {
  const docs = await listDocuments(user, { projectId });
  const photos = docs.filter((d) => d.category === "PHOTO" && d.mime.startsWith("image/"));
  const files = docs.filter((d) => !photos.includes(d));
  return (
    <section className="card space-y-5 p-5">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Files and photos ({docs.length})</h2><Link className="text-xs text-accent-ink hover:underline" href={`/dashboard/documents?projectId=${projectId}`}>Upload / manage</Link></div>
      {docs.length === 0 && <Empty title="No files yet">Upload contracts, drawings, invoices and site photos in Documents.</Empty>}
      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {photos.slice(0, 12).map((d) => <a key={d.id} href={`/api/documents/${d.id}?inline=1`} target="_blank" rel="noopener noreferrer" title={d.title}><img src={`/api/documents/${d.id}?inline=1`} alt={d.title} loading="lazy" className="aspect-square w-full rounded-lg object-cover" /></a>)}
        </div>
      )}
      {files.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {files.slice(0, 20).map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><span className="font-medium">{d.title}</span> <span className="text-muted">· {d.category[0] + d.category.slice(1).toLowerCase()} · {kb(d.size)} · {day(d.createdAt)}</span></span><a className="text-accent-ink hover:underline" href={`/api/documents/${d.id}`}>Download</a></li>)}
        </ul>
      )}
    </section>
  );
}

export async function SiteTab({ user, projectId }: { user: User; projectId: string }) {
  const [feed, mine] = await Promise.all([listFeed(user, { projectId, limit: 30 }), postableProjects(user)]);
  const options = mine.filter((p) => p.id === projectId).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
  return (
    <section className="card space-y-5 p-5">
      <h2 className="text-sm font-semibold">Site activity</h2>
      {can(user.role, "site.post.own") && options.length > 0 && <SiteUpdateForm projects={options} />}
      {feed.length === 0 ? <Empty title="No updates yet">Site teams post progress, delays, deliveries and safety notes here.</Empty> : (
        <ul className="divide-y divide-line text-sm">
          {feed.map((r) => <li key={r.id} className="py-3"><div className="text-xs text-muted">{KIND_LABEL[r.kind]} · {r.author.name} · {r.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</div><p className="mt-1 whitespace-pre-wrap">{r.body}</p></li>)}
        </ul>
      )}
    </section>
  );
}