import Link from "next/link";
import { Download } from "lucide-react";
import { requireUser } from "@/server/http";
import { cashFlow, parseRange, profitAndLoss, projectProfitability, trialBalanceReport, type ReportName } from "@/server/reports";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/cn";
import { CashflowChart } from "@/components/cashflow-chart";
import { Empty, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

const TABS: { key: ReportName; label: string }[] = [
  { key: "pnl", label: "Profit & loss" },
  { key: "cashflow", label: "Cash flow" },
  { key: "projects", label: "Project profitability" },
  { key: "receivables", label: "Outstanding receivables" },
  { key: "trial-balance", label: "Trial balance" },
];

const th = "p-4 text-xs uppercase tracking-wide text-muted";
const money = (v: bigint) => formatMoney(v);

export default async function Reports({ searchParams }: { searchParams: Promise<{ r?: string; from?: string; to?: string }> }) {
  const user = await requireUser("reports.view");
  const sp = await searchParams;
  const name = (TABS.find((t) => t.key === sp.r)?.key ?? "pnl") as ReportName;
  const range = parseRange(sp.from, sp.to);
  const fromStr = range.from.toISOString().slice(0, 10);
  const toStr = range.to.toISOString().slice(0, 10);
  const qs = `from=${fromStr}&to=${toStr}`;

  return (
    <div className="fade-in mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">Reports</h1><p className="text-sm text-muted">Built from approved ledger entries only.</p></div>
        <span className="flex flex-wrap gap-2">{(["csv", "xlsx", "pdf"] as const).map((f) => <a key={f} href={`/api/reports/${name}?${qs}&format=${f}`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm"><Download size={16} /> {f === "csv" ? "CSV" : f === "xlsx" ? "Excel" : "PDF"}</a>)}</span>
      </header>

      <nav aria-label="Report type" className="flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1 text-sm">
        {TABS.map((t) => <Link key={t.key} href={`/dashboard/finance/reports?r=${t.key}&${qs}`} className={cn("rounded-lg px-3 py-1.5", t.key === name ? "bg-accent-ink text-white" : "text-muted hover:text-ink")}>{t.label}</Link>)}
      </nav>

      {(name === "pnl" || name === "cashflow") && (
        <form className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="r" value={name} />
          <label className="text-xs text-muted">From<input name="from" type="date" defaultValue={fromStr} className="mt-1 block h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink" /></label>
          <label className="text-xs text-muted">To<input name="to" type="date" defaultValue={toStr} className="mt-1 block h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink" /></label>
          <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Apply</button>
        </form>
      )}

      {name === "pnl" && <Pnl data={await profitAndLoss(user, range)} />}
      {name === "cashflow" && <Cash data={await cashFlow(user, range)} />}
      {(name === "projects" || name === "receivables") && <Projects rows={await projectProfitability(user)} onlyReceivables={name === "receivables"} />}
      {name === "trial-balance" && <Trial data={await trialBalanceReport(user)} />}
    </div>
  );
}

function Pnl({ data }: { data: Awaited<ReturnType<typeof profitAndLoss>> }) {
  const block = (title: string, rows: { code: string; name: string; amount: bigint }[], total: bigint) => (
    <section className="card overflow-x-auto"><table className="w-full text-sm"><thead className="border-b border-line text-left"><tr><th scope="col" className={th} colSpan={2}>{title}</th></tr></thead><tbody>
      {rows.length === 0 && <tr><td className="p-4 text-muted" colSpan={2}>No posted entries in this period.</td></tr>}
      {rows.map((r) => <tr key={r.code} className="border-b border-line"><td className="p-4">{r.code} · {r.name}</td><td className="p-4 text-right tabular-nums">{money(r.amount)}</td></tr>)}
      <tr><td className="p-4 font-semibold">Total</td><td className="p-4 text-right font-semibold tabular-nums">{money(total)}</td></tr></tbody></table></section>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3"><Stat label="Income" value={money(data.totalIncome)} /><Stat label="Expenses" value={money(data.totalExpense)} /><Stat label={data.net >= 0n ? "Net profit" : "Net loss"} value={money(data.net)} /></div>
      {block("Income", data.income, data.totalIncome)}
      {block("Expenses", data.expense, data.totalExpense)}
    </div>
  );
}

function Cash({ data }: { data: Awaited<ReturnType<typeof cashFlow>> }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3"><Stat label="Opening balance" value={money(data.opening)} /><Stat label="Net movement" value={money(data.net)} /><Stat label="Closing balance" value={money(data.closing)} /></div>
      <section className="card p-5">
        {data.rows.length === 0 ? <Empty title="No cash movement in this period" /> : <CashflowChart data={data.rows.map((r) => ({ month: r.month, income: Number(r.inflow) / 100, expense: Number(r.outflow) / 100 }))} />}
        <p className="mt-2 text-xs text-muted">Orange = inflow, grey = outflow. Cash ↔ bank transfers are excluded.</p>
      </section>
    </div>
  );
}

function Projects({ rows, onlyReceivables }: { rows: Awaited<ReturnType<typeof projectProfitability>>; onlyReceivables: boolean }) {
  const list = onlyReceivables ? rows.filter((r) => r.receivable > 0n) : rows;
  if (list.length === 0) return <div className="card p-5"><Empty title={onlyReceivables ? "No outstanding receivables" : "No projects yet"} /></div>;
  return (
    <section className="card overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line"><tr><th scope="col" className={th}>Project</th><th scope="col" className={`${th} text-right`}>Contract</th>{onlyReceivables ? <><th scope="col" className={`${th} text-right`}>Received</th><th scope="col" className={`${th} text-right`}>Outstanding</th></> : <><th scope="col" className={`${th} text-right`}>Budget</th><th scope="col" className={`${th} text-right`}>Expense</th><th scope="col" className={`${th} text-right`}>Profit</th><th scope="col" className={`${th} text-right`}>Budget used</th></>}</tr></thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id} className="border-b border-line last:border-0">
              <td className="p-4"><Link className="font-medium hover:text-accent-ink" href={`/dashboard/projects/${p.id}`}>{p.code} · {p.name}</Link><div className="text-xs text-muted">{p.status.replace("_", " ")}</div></td>
              <td className="p-4 text-right tabular-nums">{money(p.contract)}</td>
              {onlyReceivables ? <><td className="p-4 text-right tabular-nums">{money(p.income)}</td><td className="p-4 text-right font-medium tabular-nums">{money(p.receivable)}</td></> : <>
                <td className="p-4 text-right tabular-nums">{money(p.budget)}</td><td className="p-4 text-right tabular-nums">{money(p.expense)}</td>
                <td className={cn("p-4 text-right tabular-nums", p.profit < 0n && "text-danger")}>{money(p.profit)}</td>
                <td className={cn("p-4 text-right tabular-nums", p.overBudget && "font-semibold text-danger")}>{p.budgetUsedPct === null ? "—" : `${p.budgetUsedPct}%`}{p.overBudget ? " ⚠" : ""}</td></>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Trial({ data }: { data: Awaited<ReturnType<typeof trialBalanceReport>> }) {
  return (
    <div className="space-y-4">
      <p className={cn("rounded-xl p-3 text-sm", data.balanced ? "bg-green-50 text-ok" : "bg-red-50 text-danger")}>{data.balanced ? "Ledger is balanced: total debits equal total credits." : "WARNING: debits and credits differ. Do not trust reports; contact support."}</p>
      <section className="card overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="border-b border-line"><tr><th scope="col" className={th}>Account</th><th scope="col" className={`${th} text-right`}>Debit</th><th scope="col" className={`${th} text-right`}>Credit</th><th scope="col" className={`${th} text-right`}>Net (Dr − Cr)</th></tr></thead>
        <tbody>
          {data.rows.map((r) => <tr key={r.code} className="border-b border-line"><td className="p-4">{r.code} · {r.name}</td><td className="p-4 text-right tabular-nums">{money(r.debit)}</td><td className="p-4 text-right tabular-nums">{money(r.credit)}</td><td className="p-4 text-right tabular-nums">{money(r.net)}</td></tr>)}
          <tr><td className="p-4 font-semibold">Totals</td><td className="p-4 text-right font-semibold tabular-nums">{money(data.debit)}</td><td className="p-4 text-right font-semibold tabular-nums">{money(data.credit)}</td><td /></tr>
        </tbody></table></section>
    </div>
  );
}
