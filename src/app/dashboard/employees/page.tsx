import Link from "next/link";
import { requireUser } from "@/server/http";
import { listEmployees } from "@/server/employees";
import { DataForm } from "@/components/data-form";
import { ActionButton } from "@/components/action-button";
import { employeeFields } from "@/components/field-sets";
import { InviteLinkButton } from "@/components/invite-link-button";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function EmployeesPage() {
  const user = await requireUser("employees.manage");
  const employees = await listEmployees(user);
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Employees</h1>
        <p className="text-sm text-muted">Employee records and logins. An employee gets a login only through a private one-time invitation link you create here (email address required).</p>
      </header>
      <section className="card overflow-x-auto">
        {employees.length === 0 ? <div className="p-5"><Empty title="No employees yet">Add your first employee below.</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">ID</th><th scope="col" className="p-4">Name</th><th scope="col" className="p-4">Position</th><th scope="col" className="p-4">Contact</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4">Login</th><th scope="col" className="relative p-4"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id} className="border-b border-line last:border-0">
                  <td className="p-4 text-muted">{e.code}</td><td className="p-4 font-medium"><Link href={`/dashboard/employees/${e.id}`} className="hover:text-accent-ink">{e.name}</Link></td><td className="p-4">{e.position ?? "—"}</td><td className="p-4">{e.phone ?? "—"}</td><td className="p-4">{e.status}</td>
                  <td className="p-4">{e.userId ? <span className="text-ok">Active login</span> : e.status === "ACTIVE" && e.email ? <InviteLinkButton employeeId={e.id} /> : <span className="text-xs text-muted">{e.email ? "—" : "Add email first"}</span>}</td>
                  <td className="p-4 text-right">
                    {e.status === "ACTIVE"
                      ? <ActionButton endpoint={`/api/employees/${e.id}`} method="PATCH" body={{ status: "SUSPENDED" }} confirm={`Suspend ${e.name}?`}>Suspend</ActionButton>
                      : <ActionButton endpoint={`/api/employees/${e.id}`} method="PATCH" body={{ status: "ACTIVE" }}>Activate</ActionButton>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card p-5"><h2 className="mb-4 text-sm font-semibold">Add employee</h2><DataForm endpoint="/api/employees" fields={employeeFields()} submit="Add employee" reset /></section>
    </div>
  );
}
