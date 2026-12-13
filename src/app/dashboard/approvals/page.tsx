import { requireUser } from "@/server/http";
import { markNotificationsRead, pendingRegistrations, unreadNotifications } from "@/server/registrations";
import { ActionButton } from "@/components/action-button";
import { pendingLeaves } from "@/server/attendance";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const user = await requireUser("employees.manage");
  const [rows, notes, leaves] = await Promise.all([pendingRegistrations(user), unreadNotifications(user), pendingLeaves(user)]);
  if (notes.length) await markNotificationsRead(user);
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Employee registration approvals</h1>
        <p className="text-sm text-muted">Employees register themselves from the sign-in page. Nobody gets access until you approve. Approved employees are then given projects and tasks.</p>
      </header>
      {notes.length > 0 && (
        <section className="card border-accent/40 bg-accent-soft p-4 text-sm">
          <b>{notes.length} new notification{notes.length > 1 ? "s" : ""}:</b>
          <ul className="mt-1 list-disc pl-5">{notes.map((n) => <li key={n.id}>{n.title}{n.body ? ` — ${n.body}` : ""}</li>)}</ul>
        </section>
      )}
      <section className="card p-5" aria-labelledby="leave-h">
        <h2 id="leave-h" className="mb-3 text-sm font-semibold">Leave requests ({leaves.length})</h2>
        {leaves.length === 0 ? (
          <p className="text-sm text-muted">No leave requests are waiting.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {leaves.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{l.user.name} · {l.day.toISOString().slice(0, 10)}</p>
                  <p className="text-xs text-muted">Reason: {l.leaveReason}</p>
                </div>
                <div className="flex gap-2">
                  <ActionButton variant="primary" endpoint={`/api/attendance/${l.id}`} body={{ decision: "APPROVE" }}>Approve leave</ActionButton>
                  <ActionButton endpoint={`/api/attendance/${l.id}`} body={{ decision: "REJECT" }} confirm={`Reject this leave? ${l.user.name} will be marked Absent for that day.`}>Reject</ActionButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>      <section className="card overflow-x-auto">
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-muted">No registrations are waiting.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr><th scope="col" className="p-4">Name</th><th scope="col" className="p-4">Job role</th><th scope="col" className="p-4">Contact</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4 text-right">Decision</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="p-4 font-medium">{r.name}<div className="text-xs font-normal text-muted">@{r.username}</div></td>
                  <td className="p-4">{r.employeeOf?.position ?? "—"}</td>
                  <td className="p-4">{r.email}<div className="text-xs text-muted">{r.employeeOf?.phone}</div></td>
                  <td className="p-4">{r.status === "PENDING_APPROVAL" ? "Pending" : "Rejected"}</td>
                  <td className="p-4">
                    <div className="flex justify-end gap-2">
                      <ActionButton variant="primary" endpoint={`/api/registrations/${r.id}`} body={{ decision: "APPROVE" }} confirm={`Approve ${r.name}? They will be able to sign in as an employee.`}>Approve</ActionButton>
                      {r.status === "PENDING_APPROVAL" && <ActionButton endpoint={`/api/registrations/${r.id}`} body={{ decision: "REJECT" }} confirm={`Reject ${r.name}?`}>Reject</ActionButton>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
