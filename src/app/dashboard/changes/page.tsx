import Link from "next/link";
import { requireUser } from "@/server/http";
import { FEEDBACK_STATUSES, listReports, STATUS_LABEL } from "@/server/feedback";
import { DataForm } from "@/components/data-form";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ChangesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser("feedback.manage");
  const status = (await searchParams).status;
  const { rows, count } = await listReports(user, status);
  const active = (FEEDBACK_STATUSES as readonly string[]).includes(status ?? "") ? status : "";
  const tab = (key: string, label: string, n?: number) => (
    <li key={key}>
      <Link href={key ? `/dashboard/changes?status=${key}` : "/dashboard/changes"} aria-current={active === key ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-sm font-medium transition ${active === key ? "bg-accent-ink text-white" : "text-muted hover:bg-bg-warm hover:text-ink"}`}>{label}{n !== undefined ? ` (${n})` : ""}</Link>
    </li>
  );
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Changes &amp; reports</h1>
        <p className="text-sm text-muted">Problems and change requests sent by employees from the bottom of their pages. Move each one along and leave a short reply; the employee is told.</p>
      </header>
      <nav aria-label="Filter by status" className="rounded-xl border border-line bg-bg p-1">
        <ul className="flex flex-wrap gap-1">{tab("", "All", Object.values(count).reduce((a, b) => a + b, 0))}{FEEDBACK_STATUSES.map((s) => tab(s, STATUS_LABEL[s], count[s]))}</ul>
      </nav>
      {rows.length === 0 ? <Empty title="Nothing here yet">When an employee sends a report it will appear in this list.</Empty> : (
        <ul className="space-y-4" data-testid="report-list">
          {rows.map((r) => (
            <li key={r.id} className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span><b className="text-ink">{r.author.name}</b> (@{r.author.username}) · {r.kind === "BUG" ? "Problem" : "Change request"}{r.page ? ` · ${r.page}` : ""}</span>
                <span>{r.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{r.message}</p>
              <div className="mt-4 border-t border-line pt-4">
                <DataForm
                  endpoint={`/api/feedback/${r.id}`}
                  submit="Save"
                  fields={[
                    { name: "status", label: "Status", type: "select", required: true, defaultValue: r.status, options: FEEDBACK_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })) },
                    { name: "note", label: "Reply to the employee (optional)", type: "textarea", defaultValue: r.adminNote ?? "", hint: "Up to 500 characters" },
                  ]}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
