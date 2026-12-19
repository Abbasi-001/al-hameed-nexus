import { requireUser } from "@/server/http";
import { listSalary, monthLabel } from "@/server/salary";
import { recentMonths, MONTH_RE } from "@/lib/datetime";
import { SalaryToggle } from "@/components/salary-toggle";
import { Empty } from "@/components/ui";
import { SalaryDonut } from "@/components/donut-chart";

export const dynamic = "force-dynamic";

export default async function SalaryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser("salary.manage");
  const sp = await searchParams;
  const months = recentMonths(12);
  const month = sp.month && MONTH_RE.test(sp.month) && months.includes(sp.month) ? sp.month : months[0]!;
  const { rows } = await listSalary(user, month);
  const paidCount = rows.filter((r) => r.paid).length;

  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Salary</h1>
        <p className="text-sm text-muted">Tick an employee when their salary has been paid. They get a notification and see “Paid” in their portal. NEXUS stores no salary amounts, only whether it was paid.</p>
      </header>

      <form method="get" className="card flex flex-wrap items-end gap-3 p-4" aria-label="Choose month">
        <label className="text-sm"><span className="mb-1 block font-medium">Month</span>
          <select name="month" defaultValue={month} className="h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent">{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
        </label>
        <button type="submit" className="h-10 rounded-xl bg-accent px-4 text-sm font-medium text-white">Show</button>
        <p className="ml-auto text-sm text-muted">{paidCount} of {rows.length} paid</p>
      </form>

      <section className="card p-5" aria-label="Salary chart">
        <SalaryDonut title={`${monthLabel(month)}, all employees`} paid={paidCount} total={rows.length} />
      </section>

      <section className="card" aria-label={`Salary for ${monthLabel(month)}`}>
        {rows.length === 0 ? <div className="p-4"><Empty title="No active employees yet" /></div> : (
          <ul className="divide-y divide-line text-sm">
            {rows.map((r) => (
              <li key={r.userId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.code}{r.position ? ` · ${r.position}` : ""}</p></div>
                <SalaryToggle userId={r.userId} month={month} name={r.name} paid={r.paid} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
