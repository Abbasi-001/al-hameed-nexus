import { requireUser } from "@/server/http";
import { METRICS, parseMetric, teamProgress } from "@/server/progress";
import { eligibleEmployees, latestWinner, recentWinners } from "@/server/recognition";
import { recentMonths, todayPkt } from "@/lib/datetime";
import { DataForm } from "@/components/data-form";
import { LineChart } from "@/components/line-chart";
import { longMonth, RecognitionCard } from "@/components/recognition-card";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const select = "h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent";

export default async function ProgressPage({ searchParams }: { searchParams: Promise<{ metric?: string }> }) {
  const user = await requireUser("progress.view");
  const metric = parseMetric((await searchParams).metric);
  const [progress, winner, history, people] = await Promise.all([teamProgress(user, metric, 6), latestWinner(user), recentWinners(user, 12), eligibleEmployees(user)]);
  const months = recentMonths(6);

  return (
    <div className="fade-in mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Team progress &amp; recognition</h1>
        <p className="text-sm text-muted">See how every employee is doing month by month, and pick the Employee of the Month. The winner is shown to all employees on their portal.</p>
      </header>

      <section className="card p-5" aria-labelledby="progress-h">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 id="progress-h" className="text-sm font-semibold">{METRICS[metric].label}, last 6 months</h2>
          <form method="get" className="flex items-end gap-2" aria-label="Choose what to show">
            <label className="text-sm"><span className="mb-1 block font-medium">Show</span>
              <select name="metric" aria-label="Show" defaultValue={metric} className={select}>{Object.entries(METRICS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            </label>
            <button type="submit" className="h-10 rounded-xl bg-accent px-4 text-sm font-medium text-white">Show</button>
          </form>
        </div>
        {progress.series.length === 0 ? <Empty title="No active employees yet" /> : (
          <LineChart title={METRICS[metric].label} unit={METRICS[metric].unit} months={progress.months} series={progress.series.map((s) => ({ key: s.userId, label: s.name, values: s.values }))} />
        )}
      </section>

      <section className="space-y-4" aria-labelledby="eom-admin-h">
        <h2 id="eom-admin-h" className="text-sm font-semibold">Employee of the Month</h2>
        {winner ? <RecognitionCard winner={winner} /> : <Empty title="No Employee of the Month chosen yet">Pick one below. Every employee will see it on their portal.</Empty>}

        <div className="card p-5">
          <h3 className="mb-1 text-sm font-semibold">Choose the winner</h3>
          <p className="mb-4 text-xs text-muted">Choosing a month that already has a winner replaces it. The new winner gets a notification and the change is written to the audit log.</p>
          {people.length === 0 ? <Empty title="No active employees with a login yet" /> : (
            <DataForm
              endpoint="/api/recognition"
              submit="Save Employee of the Month"
              fields={[
                { name: "userId", label: "Employee", type: "select", required: true, options: [{ value: "", label: "Choose…" }, ...people.map((p) => ({ value: p.id, label: p.employeeOf?.code ? `${p.name} (${p.employeeOf.code})` : p.name }))] },
                { name: "month", label: "Month", type: "select", required: true, defaultValue: todayPkt().slice(0, 7), options: months.map((m) => ({ value: m, label: longMonth(m) })) },
                { name: "note", label: "Why (optional, shown to everyone)", type: "textarea", hint: "Up to 300 characters" },
              ]}
            />
          )}
        </div>

        {history.length > 0 && (
          <div className="card p-5">
            <h3 className="mb-3 text-sm font-semibold">Past winners</h3>
            <ul className="divide-y divide-line text-sm" data-testid="past-winners">
              {history.map((h) => <li key={h.month} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-medium">{h.name}</span><span className="text-muted">{longMonth(h.month)}</span></li>)}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
