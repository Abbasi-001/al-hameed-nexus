import { requireUser } from "@/server/http";
import { listWorksheets } from "@/server/tasks";
import { ActionButton } from "@/components/action-button";
import { ReasonButton } from "@/components/reason-button";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const BADGE: Record<string, string> = { SUBMITTED: "bg-amber-50 text-amber-700", APPROVED: "bg-green-50 text-ok", RETURNED: "bg-red-50 text-danger" };

export default async function WorksheetsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser("worksheets.review");
  const sp = await searchParams;
  const sheets = await listWorksheets(user, { status: sp.status ?? "SUBMITTED" });
  const current = sp.status ?? "SUBMITTED";
  return (
    <div className="fade-in mx-auto max-w-5xl space-y-6">
      <header><h1 className="text-2xl font-semibold tracking-tight">Daily worksheets</h1><p className="text-sm text-muted">Review employees&apos; daily reports. Approved reports are locked.</p></header>
      <nav aria-label="Worksheet status" className="flex gap-1 rounded-xl border border-line bg-white p-1 text-sm">
        {[["SUBMITTED", "To review"], ["APPROVED", "Approved"], ["RETURNED", "Returned"]].map(([k, l]) => (
          <a key={k} href={`/dashboard/worksheets?status=${k}`} className={`rounded-lg px-3 py-1.5 ${current === k ? "bg-accent-ink text-white" : "text-muted hover:text-ink"}`}>{l}</a>
        ))}
      </nav>
      <section className="card divide-y divide-line">
        {sheets.length === 0 ? <div className="p-5"><Empty title="Nothing here" /></div> : sheets.map((w) => (
          <article key={w.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{w.employee.name} <span className="text-muted">· {w.date.toISOString().slice(0, 10)} · {w.hours.toString()} h{w.project ? ` · ${w.project.code}` : ""}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-muted">{w.summary}</p>
              {w.reviewNote && <p className="mt-1 text-xs text-danger">Note: {w.reviewNote}</p>}
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[w.status]}`}>{w.status}</span>
              {w.status === "SUBMITTED" && (<><ActionButton variant="primary" endpoint={`/api/worksheets/${w.id}/review`} body={{ decision: "APPROVED" }}>Approve</ActionButton><ReasonButton endpoint={`/api/worksheets/${w.id}/review`} label="Return" prompt="What should the employee fix?" danger /></>)}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
