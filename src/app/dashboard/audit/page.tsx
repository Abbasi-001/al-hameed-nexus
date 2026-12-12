import Link from "next/link";
import { requireUser } from "@/server/http";
import { listAuditEvents } from "@/server/audit-viewer";
import { stampPkt } from "@/lib/datetime";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

type Search = { action?: string; result?: string; from?: string; to?: string; before?: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser("audit.view");
  const sp = await searchParams;
  let data;
  try {
    data = await listAuditEvents(user, sp);
  } catch {
    data = { events: [], nextBefore: null }; // malformed filter in the URL: show an empty list instead of an error page
  }
  const q = new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== "before" && v) as [string, string][]);
  return (
    <div className="fade-in mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="text-sm text-muted">Append-only record of sign-ins, approvals and changes. It cannot be edited or deleted from the application.</p>
      </header>
      <form className="card flex flex-wrap items-end gap-3 p-4" method="get">
        <label className="text-xs">Action contains<input name="action" defaultValue={sp.action ?? ""} className="mt-1 block h-9 rounded-lg border border-line px-2 text-sm" placeholder="finance." /></label>
        <label className="text-xs">Result
          <select name="result" defaultValue={sp.result ?? ""} className="mt-1 block h-9 rounded-lg border border-line px-2 text-sm"><option value="">Any</option><option>OK</option><option>FAILED</option><option>DENIED</option></select>
        </label>
        <label className="text-xs">From<input type="date" name="from" defaultValue={sp.from ?? ""} className="mt-1 block h-9 rounded-lg border border-line px-2 text-sm" /></label>
        <label className="text-xs">To<input type="date" name="to" defaultValue={sp.to ?? ""} className="mt-1 block h-9 rounded-lg border border-line px-2 text-sm" /></label>
        <button className="h-9 rounded-lg bg-accent-ink px-4 text-sm font-medium text-white">Filter</button>
      </form>
      {data.events.length === 0 ? <Empty title="No events">Nothing matches these filters.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-3">Time (PKT)</th><th scope="col" className="p-3">Action</th><th scope="col" className="p-3">Result</th><th scope="col" className="p-3">Record</th><th scope="col" className="p-3">User</th><th scope="col" className="p-3">Details</th></tr></thead>
            <tbody>
              {data.events.map((e) => (
                <tr key={e.id} className="border-b border-line align-top last:border-0">
                  <td className="whitespace-nowrap p-3 text-muted">{stampPkt(e.at)}</td>
                  <td className="p-3 font-medium">{e.action}</td>
                  <td className={e.result === "OK" ? "p-3 text-ok" : "p-3 text-danger"}>{e.result}</td>
                  <td className="p-3 text-xs text-muted">{e.entity ? `${e.entity} ${e.entityId ?? ""}` : "—"}</td>
                  <td className="p-3 font-mono text-xs text-muted">{e.userId ?? "—"}</td>
                  <td className="max-w-xs break-words p-3 font-mono text-xs text-muted">{e.metadata ? JSON.stringify(e.metadata) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.nextBefore && <Link className="text-sm font-medium text-accent-ink hover:underline" href={`/dashboard/audit?${new URLSearchParams([...q.entries(), ["before", data.nextBefore]]).toString()}`}>Older events →</Link>}
    </div>
  );
}
