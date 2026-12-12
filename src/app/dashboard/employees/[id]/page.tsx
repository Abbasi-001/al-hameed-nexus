import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { db } from "@/lib/db";
import { GRANTABLE_TO_EMPLOYEE } from "@/lib/rbac";
import { employeeGrants } from "@/server/employee-access";
import { PermissionsForm } from "@/components/permissions-form";
import { ActionButton } from "@/components/action-button";

export const dynamic = "force-dynamic";

export default async function EmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("employees.manage");
  const { id } = await params;
  const e = await db.employee.findUnique({
    where: { id },
    include: {
      user: { select: { status: true, username: true, lastLoginAt: true } },
      assignments: { where: { endedAt: null }, include: { project: { select: { id: true, code: true, name: true } } }, orderBy: { assignedAt: "desc" } },
      _count: { select: { tasks: true, worksheets: true } },
    },
  });
  if (!e) notFound();
  const granted = await employeeGrants(user, id);
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <Link href="/dashboard/employees" className="text-sm text-muted hover:text-ink">← Employees</Link>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{e.name}</h1>
        <p className="text-sm text-muted">{e.code} · {e.position ?? "no job role"} · {e.email ?? "no email"} · {e.phone ?? "no phone"}</p>
        <p className="mt-1 text-sm">Employment: <b>{e.status}</b> · Login: {e.user ? <><b>{e.user.status.replace("_", " ")}</b> (@{e.user.username})</> : "none yet"}</p>
        <div className="mt-3 flex gap-2">
          {e.status === "ACTIVE"
            ? <ActionButton endpoint={`/api/employees/${e.id}`} method="PATCH" body={{ status: "SUSPENDED" }} confirm={`Deactivate ${e.name}? They are signed out immediately.`}>Deactivate</ActionButton>
            : <ActionButton endpoint={`/api/employees/${e.id}`} method="PATCH" body={{ status: "ACTIVE" }} confirm={`Activate ${e.name}?`}>Activate / reactivate</ActionButton>}
        </div>
      </header>

      <section className="card p-5">
        <h2 className="mb-1 text-sm font-semibold">Permissions</h2>
        <p className="mb-4 text-xs text-muted">Every employee can see their own tasks, submit worksheets and view their assigned projects (no money figures). Anything below is an extra, granted only to this person. Finance, approvals and administration can never be granted here.</p>
        {e.user
          ? <PermissionsForm employeeId={e.id} items={GRANTABLE_TO_EMPLOYEE.map((g) => ({ key: g.key, label: g.label, hint: g.hint }))} granted={granted} />
          : <p className="text-sm text-muted">This employee has no login yet, so there is nothing to grant.</p>}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Assigned projects</h2>
        {e.assignments.length === 0 ? <p className="text-sm text-muted">None. Assign from a project&apos;s Team section.</p> : (
          <ul className="space-y-1 text-sm">{e.assignments.map((a) => <li key={a.id}><Link className="text-accent-ink underline" href={`/dashboard/projects/${a.project.id}`}>{a.project.code} · {a.project.name}</Link>{a.role ? <span className="text-muted"> — {a.role}</span> : null}</li>)}</ul>
        )}
        <p className="mt-3 text-xs text-muted">{e._count.tasks} task(s) · {e._count.worksheets} worksheet(s) · <Link className="underline" href={`/dashboard/tasks?assigneeId=${e.id}`}>view tasks</Link></p>
      </section>
    </div>
  );
}
