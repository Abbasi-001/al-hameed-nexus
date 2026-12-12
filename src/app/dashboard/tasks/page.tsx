import Link from "next/link";
import { requireUser } from "@/server/http";
import { listTasks } from "@/server/tasks";
import { db } from "@/lib/db";
import { DataForm, type FieldDef } from "@/components/data-form";
import { ActionButton } from "@/components/action-button";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

const BADGE: Record<string, string> = { TODO: "bg-bg-warm text-muted", IN_PROGRESS: "bg-amber-50 text-amber-700", BLOCKED: "bg-red-50 text-danger", DONE: "bg-green-50 text-ok" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ status?: string; assigneeId?: string }> }) {
  const user = await requireUser("tasks.manage");
  const sp = await searchParams;
  const [tasks, employees, projects] = await Promise.all([
    listTasks(user, sp),
    db.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.project.findMany({ where: { status: { not: "CANCELLED" } }, orderBy: { code: "asc" }, select: { id: true, name: true, code: true }, take: 500 }),
  ]);
  const fields: FieldDef[] = [
    { name: "title", label: "Task", required: true, wide: true },
    { name: "assigneeId", label: "Assign to", type: "select", required: true, options: [{ value: "", label: "— choose employee —" }, ...employees.map((e) => ({ value: e.id, label: `${e.code} · ${e.name}` }))] },
    { name: "projectId", label: "Project (optional)", type: "select", options: [{ value: "", label: "— none —" }, ...projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))] },
    { name: "priority", label: "Priority", type: "select", defaultValue: "NORMAL", options: [{ value: "LOW", label: "Low" }, { value: "NORMAL", label: "Normal" }, { value: "HIGH", label: "High" }] },
    { name: "dueDate", label: "Due date", type: "date" },
    { name: "description", label: "Details", type: "textarea" },
  ];
  const input = "h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent";
  return (
    <div className="fade-in mx-auto max-w-5xl space-y-8">
      <header><h1 className="text-2xl font-semibold tracking-tight">Tasks</h1><p className="text-sm text-muted">Assign work to employees. They see and update only their own tasks in the employee portal.</p></header>
      <form className="flex flex-wrap gap-2">
        <select name="status" defaultValue={sp.status ?? ""} className={input}><option value="">All statuses</option><option value="TODO">To do</option><option value="IN_PROGRESS">In progress</option><option value="BLOCKED">Blocked</option><option value="DONE">Done</option></select>
        <select name="assigneeId" defaultValue={sp.assigneeId ?? ""} className={input}><option value="">All employees</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>
      <section className="card overflow-x-auto">
        {tasks.length === 0 ? <div className="p-5"><Empty title="No tasks">Create the first task below.</Empty></div> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">Task</th><th scope="col" className="p-4">Assignee</th><th scope="col" className="p-4">Project</th><th scope="col" className="p-4">Due</th><th scope="col" className="p-4">Status</th><th scope="col" className="relative p-4"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <td className="p-4"><Link href={`/dashboard/tasks/${t.id}`} className="font-medium hover:text-accent-ink">{t.title}</Link><div className="text-xs text-muted">{t.progressPct}% done</div>{t.priority === "HIGH" && <span className="text-xs text-danger">High priority</span>}</td>
                  <td className="p-4">{t.assignee.name}</td>
                  <td className="p-4 text-muted">{t.project?.code ?? "—"}</td>
                  <td className="p-4 whitespace-nowrap text-muted">{t.dueDate ? t.dueDate.toISOString().slice(0, 10) : "—"}</td>
                  <td className="p-4"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[t.status]}`}>{t.status.replace("_", " ")}</span></td>
                  <td className="p-4 text-right">{t.status !== "DONE" && <ActionButton endpoint={`/api/tasks/${t.id}`} method="PATCH" body={{ status: "DONE" }}>Mark done</ActionButton>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card p-5"><h2 className="mb-4 text-sm font-semibold">New task</h2><DataForm endpoint="/api/tasks" fields={fields} submit="Create task" /></section>
    </div>
  );
}
