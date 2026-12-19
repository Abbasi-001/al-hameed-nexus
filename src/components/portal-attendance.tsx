import { ActionButton } from "@/components/action-button";
import { DataForm } from "@/components/data-form";
import { Empty } from "@/components/ui";
import { timePkt, workedText } from "@/lib/datetime";

export type AttendanceRow = {
  id: string;
  day: Date;
  status: "PRESENT" | "ABSENT" | "LEAVE";
  leaveReason: string | null;
  leaveDecision: "PENDING" | "APPROVED" | "REJECTED" | null;
  correctionReason: string | null;
  checkInAt: Date | null;
  checkOutAt: Date | null;
};

/** "In 09:05 · Out 17:30 · 8h 25m", only for Present days that have a check-in. */
export function timesText(r: Pick<AttendanceRow, "status" | "checkInAt" | "checkOutAt">): string | null {
  if (r.status !== "PRESENT" || !r.checkInAt) return null;
  const worked = workedText(r.checkInAt, r.checkOutAt);
  return `In ${timePkt(r.checkInAt)} · Out ${r.checkOutAt ? timePkt(r.checkOutAt) : "not yet"}${worked ? ` · ${worked}` : ""}`;
}

/** Plain-words status for one day, used by the employee portal and the admin tables. */
export function statusText(r: Pick<AttendanceRow, "status" | "leaveDecision">): string {
  if (r.status === "PRESENT") return "Present";
  if (r.status === "ABSENT") return r.leaveDecision === "REJECTED" ? "Absent (leave not approved)" : "Absent";
  return r.leaveDecision === "PENDING" ? "Leave — waiting for approval" : "Leave (approved)";
}

const TONE: Record<AttendanceRow["status"], string> = { PRESENT: "bg-green-50 text-ok", ABSENT: "bg-red-50 text-danger", LEAVE: "bg-amber-50 text-amber-700" };

export function StatusPill({ row }: { row: Pick<AttendanceRow, "status" | "leaveDecision"> }) {
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE[row.status]}`}>{statusText(row)}</span>;
}

/** Employee portal: choose today's status, see the last 60 days. */
export function PortalAttendance({ today, rows }: { today: string; rows: AttendanceRow[] }) {
  const current = rows.find((r) => r.day.toISOString().slice(0, 10) === today);
  const locked = !!current && (current.leaveDecision === "APPROVED" || current.leaveDecision === "REJECTED" || !!current.correctionReason);
  return (
    <section className="card p-5" aria-labelledby="attendance-h">
      <h2 id="attendance-h" className="mb-1 text-sm font-semibold">My attendance</h2>
      <p className="mb-4 text-xs text-muted">Choose one for today ({today}). You can change it until an administrator decides.</p>

      <p className="mb-3 text-sm" data-testid="attendance-today">
        Today: {current ? <StatusPill row={current} /> : <span className="text-muted">not marked yet</span>}
        {current?.leaveReason && current.status === "LEAVE" && <span className="ml-2 text-xs text-muted">Reason: {current.leaveReason}</span>}
      </p>
      {current && timesText(current) && <p className="mb-3 text-sm text-muted" data-testid="attendance-times">{timesText(current)}</p>}

      {current?.status === "PRESENT" && current.checkInAt && !current.checkOutAt && (
        <div className="mb-4"><ActionButton endpoint="/api/attendance/checkout" body={{}}>Check out</ActionButton></div>
      )}

      {locked ? (
        <p className="rounded-lg bg-bg-warm px-3 py-2 text-xs text-muted">An administrator has already decided today, so it can no longer be changed here.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="primary" endpoint="/api/attendance" body={{ status: "PRESENT" }}>Present</ActionButton>
            <ActionButton endpoint="/api/attendance" body={{ status: "ABSENT" }}>Absent</ActionButton>
          </div>
          <p className="-mt-2 text-xs text-muted">Pressing Present also saves your check-in time.</p>
          <div className="rounded-xl border border-line p-3">
            <p className="mb-2 text-xs font-medium">Leave — your administrator will approve or reject it</p>
            <DataForm endpoint="/api/attendance" extra={{ status: "LEAVE" }} submit="Request leave" fields={[{ name: "reason", label: "Why do you need leave?", type: "textarea", required: true, hint: "5 to 500 characters" }]} />
          </div>
        </div>
      )}

      <h3 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-muted">Last 60 days</h3>
      {rows.length === 0 ? <Empty title="No attendance yet" /> : (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{r.day.toISOString().slice(0, 10)}{timesText(r) ? <span className="ml-2 text-xs text-muted">{timesText(r)}</span> : null}{r.leaveReason ? <span className="ml-2 text-xs text-muted">{r.leaveReason}</span> : null}{r.correctionReason ? <span className="ml-2 text-xs text-muted">(corrected: {r.correctionReason})</span> : null}</span>
              <StatusPill row={r} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Employee portal: paid / not paid for the last months. No amounts. */
export function PortalSalary({ months }: { months: { month: string; label: string; paid: boolean }[] }) {
  return (
    <section className="card p-5" aria-labelledby="salary-h">
      <h2 id="salary-h" className="mb-3 text-sm font-semibold">My salary</h2>
      <ul className="divide-y divide-line text-sm">
        {months.map((m) => (
          <li key={m.month} className="flex items-center justify-between gap-3 py-2">
            <span>{m.label}</span>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${m.paid ? "bg-green-50 text-ok" : "bg-bg-warm text-muted"}`}>{m.paid ? "Paid" : "Not yet paid"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
