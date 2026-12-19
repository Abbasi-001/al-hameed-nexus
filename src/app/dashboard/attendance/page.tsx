import { requireUser } from "@/server/http";
import { dayBoard, listMonth, pendingLeaves } from "@/server/attendance";
import { monthLabel } from "@/server/salary";
import { recentMonths, timePkt, todayPkt, workedText, MONTH_RE } from "@/lib/datetime";
import { ActionButton } from "@/components/action-button";
import { DataForm } from "@/components/data-form";
import { StatusPill } from "@/components/portal-attendance";
import { Empty } from "@/components/ui";
import { AttendanceDonut } from "@/components/donut-chart";

export const dynamic = "force-dynamic";

const select = "h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent";

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ month?: string; employee?: string; status?: string }> }) {
  const user = await requireUser("attendance.manage");
  const sp = await searchParams;
  const months = recentMonths(12);
  const month = sp.month && MONTH_RE.test(sp.month) ? sp.month : months[0]!;
  const monthOptions = months.includes(month) ? months : [month, ...months];
  const [data, pending, board] = await Promise.all([listMonth(user, { month, userId: sp.employee || undefined, status: sp.status || undefined }), pendingLeaves(user), dayBoard(user)]);
  const all = await listMonth(user, { month });
  const today = todayPkt();
  const sum = (k: "present" | "absent" | "leave" | "pending") => all.summary.reduce((n, s) => n + s[k], 0);

  return (
    <div className="fade-in mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
        <p className="text-sm text-muted">Employees mark Present, Absent or Leave themselves. Leave waits here for your decision: approve keeps it as Leave, reject makes the day Absent. History is never deleted.</p>
      </header>

      <section className="card overflow-x-auto" aria-labelledby="today-h">
        <h2 id="today-h" className="p-4 pb-0 text-sm font-semibold">Today ({todayPkt()}) — who is in</h2>
        {board.length === 0 ? <div className="p-4"><Empty title="No active employees yet" /></div> : (
          <table className="w-full text-left text-sm" data-testid="today-board">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr><th scope="col" className="p-4">Employee</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4">In</th><th scope="col" className="p-4">Out</th><th scope="col" className="p-4">Worked</th></tr>
            </thead>
            <tbody>
              {board.map((b) => (
                <tr key={b.userId} className="border-b border-line last:border-0">
                  <td className="p-4 font-medium">{b.name}<div className="text-xs font-normal text-muted">{b.code}</div></td>
                  <td className="p-4">{b.row ? <StatusPill row={b.row} /> : <span className="text-muted">not marked yet</span>}</td>
                  <td className="p-4 tabular-nums">{b.row?.status === "PRESENT" ? timePkt(b.row.checkInAt) : "—"}</td>
                  <td className="p-4 tabular-nums">{b.row?.status === "PRESENT" ? (b.row.checkOutAt ? timePkt(b.row.checkOutAt) : b.row.checkInAt ? "still in" : "—") : "—"}</td>
                  <td className="p-4 tabular-nums">{b.row?.status === "PRESENT" ? (workedText(b.row.checkInAt, b.row.checkOutAt) ?? "—") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card p-5" aria-labelledby="pending-h">
        <h2 id="pending-h" className="mb-3 text-sm font-semibold">Leave waiting for your decision ({pending.length})</h2>
        {pending.length === 0 ? <Empty title="No leave requests are waiting" /> : (
          <ul className="divide-y divide-line text-sm">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.user.name}{p.user.employeeOf?.code ? <span className="ml-2 text-xs font-normal text-muted">{p.user.employeeOf.code}</span> : null} · {p.day.toISOString().slice(0, 10)}</p>
                  <p className="text-xs text-muted">Reason: {p.leaveReason}</p>
                </div>
                <div className="flex gap-2">
                  <ActionButton variant="primary" endpoint={`/api/attendance/${p.id}`} body={{ decision: "APPROVE" }}>Approve</ActionButton>
                  <ActionButton endpoint={`/api/attendance/${p.id}`} body={{ decision: "REJECT" }} confirm={`Reject this leave? ${p.user.name} will be marked Absent for that day.`}>Reject</ActionButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form method="get" className="card flex flex-wrap items-end gap-3 p-4" aria-label="Attendance filters">
        <label className="text-sm"><span className="mb-1 block font-medium">Month</span>
          <select name="month" defaultValue={month} className={select}>{monthOptions.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
        </label>
        <label className="text-sm"><span className="mb-1 block font-medium">Employee</span>
          <select name="employee" defaultValue={sp.employee ?? ""} className={select}><option value="">All employees</option>{all.summary.map((s) => <option key={s.userId} value={s.userId}>{s.name}</option>)}</select>
        </label>
        <label className="text-sm"><span className="mb-1 block font-medium">Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className={select}><option value="">Any</option><option value="PRESENT">Present</option><option value="ABSENT">Absent</option><option value="LEAVE">Leave</option></select>
        </label>
        <button type="submit" className="h-10 rounded-xl bg-accent px-4 text-sm font-medium text-white">Show</button>
        <a href={`/api/attendance/export?month=${month}`} className="h-10 rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:border-accent">Download CSV</a>
      </form>

      <section className="card p-5" aria-label="Attendance chart">
        <AttendanceDonut title={`${monthLabel(month)}, all employees`} present={sum("present")} absent={sum("absent")} leave={sum("leave")} waiting={sum("pending")} />
      </section>

      <section className="card overflow-x-auto" aria-labelledby="summary-h">
        <h2 id="summary-h" className="p-4 pb-0 text-sm font-semibold">{monthLabel(month)} — totals</h2>
        {data.summary.length === 0 ? <div className="p-4"><Empty title="No employees yet" /></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr><th scope="col" className="p-4">Employee</th><th scope="col" className="p-4">Present</th><th scope="col" className="p-4">Absent</th><th scope="col" className="p-4">Leave</th><th scope="col" className="p-4">Waiting</th></tr>
            </thead>
            <tbody>
              {data.summary.map((s) => (
                <tr key={s.userId} className="border-b border-line last:border-0">
                  <td className="p-4 font-medium">{s.name}<div className="text-xs font-normal text-muted">{s.code}{s.active ? "" : " · inactive"}</div></td>
                  <td className="p-4">{s.present}</td><td className="p-4">{s.absent}</td><td className="p-4">{s.leave}</td><td className="p-4">{s.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card overflow-x-auto" aria-labelledby="records-h">
        <h2 id="records-h" className="p-4 pb-0 text-sm font-semibold">Day by day</h2>
        {data.records.length === 0 ? <div className="p-4"><Empty title="Nothing recorded for this selection" /></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr><th scope="col" className="p-4">Date</th><th scope="col" className="p-4">Employee</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4">In</th><th scope="col" className="p-4">Out</th><th scope="col" className="p-4">Worked</th><th scope="col" className="p-4">Note</th></tr>
            </thead>
            <tbody>
              {data.records.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="p-4">{r.day.toISOString().slice(0, 10)}</td>
                  <td className="p-4 font-medium">{r.employeeName}</td>
                  <td className="p-4"><StatusPill row={r} /></td>
                  <td className="p-4 tabular-nums">{r.status === "PRESENT" ? timePkt(r.checkInAt) : "—"}</td>
                  <td className="p-4 tabular-nums">{r.status === "PRESENT" ? timePkt(r.checkOutAt) : "—"}</td>
                  <td className="p-4 tabular-nums">{r.status === "PRESENT" ? (workedText(r.checkInAt, r.checkOutAt) ?? "—") : "—"}</td>
                  <td className="p-4 text-xs text-muted">{[r.leaveReason, r.correctionReason ? `Corrected: ${r.correctionReason}` : null].filter(Boolean).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card p-5" aria-labelledby="fix-h">
        <h2 id="fix-h" className="mb-1 text-sm font-semibold">Correct a day</h2>
        <p className="mb-4 text-xs text-muted">Use this when an employee forgot to mark or marked the wrong thing. A reason is required and the change is written to the audit log.</p>
        <DataForm
          endpoint="/api/attendance/correct"
          submit="Save correction"
          reset
          fields={[
            { name: "userId", label: "Employee", type: "select", required: true, options: [{ value: "", label: "Choose…" }, ...all.summary.map((s) => ({ value: s.userId, label: `${s.name} (${s.code})` }))] },
            { name: "day", label: "Date", type: "date", defaultValue: today, required: true },
            { name: "status", label: "Set to", type: "select", required: true, options: [{ value: "PRESENT", label: "Present" }, { value: "ABSENT", label: "Absent" }, { value: "LEAVE", label: "Leave (approved)" }] },
            { name: "reason", label: "Reason", type: "textarea", required: true, hint: "At least 5 characters" },
          ]}
        />
      </section>
    </div>
  );
}
