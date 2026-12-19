import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/http";
import { hasGrant } from "@/server/employee-access";
import { financeProjectChoices, myEntries } from "@/server/employee-finance";
import { EXPENSE_TYPES, INCOME_TYPES } from "@/server/finance";
import { EntryForm } from "@/components/entry-form";
import { Empty } from "@/components/ui";
import { ReportFooter } from "@/components/report-footer";
import { formatMoney, toMinor } from "@/lib/money";

export const dynamic = "force-dynamic";

const BADGE: Record<string, string> = { PENDING_APPROVAL: "bg-amber-50 text-amber-700", POSTED: "bg-green-50 text-ok", REJECTED: "bg-red-50 text-danger" };
const LABEL: Record<string, string> = { PENDING_APPROVAL: "Pending approval", POSTED: "Approved", REJECTED: "Rejected" };
const opts = (o: Record<string, { label: string }>) => Object.entries(o).map(([value, v]) => ({ value, label: v.label }));

export default async function EmployeeFinance() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "SUPER_ADMIN") redirect("/dashboard/finance");
  if (user.role !== "EMPLOYEE" || !(await hasGrant(user, "finance.enter.own"))) redirect("/portal");

  const [entries, projects] = await Promise.all([myEntries(user), financeProjectChoices(user)]);
  return (
    <main id="main" tabIndex={-1} className="outline-none fade-in mx-auto max-w-3xl space-y-8 p-4 sm:p-8">
      <header>
        <Link href="/portal" className="text-xs text-muted hover:text-ink">← Back to my portal</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Finance entries</h1>
        <p className="text-sm text-muted">Record income and expenses. Every entry waits for administrator approval; you can see only your own entries.</p>
      </header>
      <section className="card p-5">
        <EntryForm endpoint="/api/my/finance" today={new Date().toISOString().slice(0, 10)} projects={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))} incomeTypes={opts(INCOME_TYPES)} expenseTypes={opts(EXPENSE_TYPES)} />
      </section>
      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">My recent entries</h2>
        {entries.length === 0 ? <Empty title="No entries yet">Entries you submit will appear here with their approval status.</Empty> : (
          <ul className="divide-y divide-line">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{e.description}</p>
                  <p className="text-xs text-muted">{e.txId} · {e.date.toISOString().slice(0, 10)} · {[e.category, e.project ? e.project.code : null].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="font-medium tabular-nums">{formatMoney(toMinor(e.amount))}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs ${BADGE[e.status] ?? ""}`}>{LABEL[e.status] ?? e.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ReportFooter />
    </main>
  );
}