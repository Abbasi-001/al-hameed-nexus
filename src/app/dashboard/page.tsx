import Link from "next/link";
import { Stat, Empty } from "@/components/ui";
import { CashflowChart } from "@/components/cashflow-chart";
import { dashboardData, type Range } from "@/server/dashboard";
import { requireUser } from "@/server/http";
import { formatMoney, toMinor } from "@/lib/money";
import { cn } from "@/lib/cn";

export const dynamic = "force-dynamic";

const RANGES: { key: Range; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "year", label: "This year" },
];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const sp = await searchParams;
  const range = (RANGES.find((r) => r.key === sp.range)?.key ?? "month") as Range;
  const user = await requireUser("dashboard.view"); // never rely on the layout alone: it is skipped on partial renders
  const d = await dashboardData(user, range);
  const money = (v: string) => formatMoney(toMinor(v));

  return (
    <div className="fade-in mx-auto max-w-6xl space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted">Live figures from posted ledger records.</p>
        </div>
        <nav aria-label="Period" className="flex gap-1 rounded-xl border border-line bg-white p-1 text-sm">
          {RANGES.map((r) => (
            <Link key={r.key} href={`/dashboard?range=${r.key}`} className={cn("rounded-lg px-3 py-1.5", r.key === range ? "bg-accent-ink text-white" : "text-muted hover:text-ink")}>{r.label}</Link>
          ))}
        </nav>
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Revenue" value={money(d.revenue)} />
        <Stat label="Expenses" value={money(d.expenses)} />
        <Stat label="Cash balance" value={money(d.cashBalance)} sub="All time, cash & bank accounts" />
        <Stat label="Pending approvals" value={String(d.pendingApprovals)} />
        <Stat label="Active projects" value={String(d.activeProjects)} />
        <Stat label="Completed projects" value={String(d.completedProjects)} />
        <Stat label="Clients" value={String(d.clients)} />
        <Stat label="Employees" value={String(d.employees)} />
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold">Revenue vs expenses — last 12 months</h2>
        {d.monthly.length ? <CashflowChart data={d.monthly} /> : <Empty title="No financial records yet">Posted income and expense entries will appear here.</Empty>}
      </section>
    </div>
  );
}
