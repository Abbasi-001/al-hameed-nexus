import { TaskControls } from "@/components/task-controls";
import { stampPkt } from "@/lib/datetime";
import type { taskDetail } from "@/server/task-workflow";

type Detail = Awaited<ReturnType<typeof taskDetail>>;

const BADGE: Record<string, string> = { TODO: "bg-bg-warm text-muted", IN_PROGRESS: "bg-amber-50 text-amber-700", BLOCKED: "bg-red-50 text-danger", DONE: "bg-green-50 text-ok" };
const stamp = stampPkt;
const label = (s: string | null) => (s ? s.replace("_", " ").toLowerCase() : "");

function describe(e: Detail["events"][number]) {
  switch (e.kind) {
    case "CREATED": return `created the task. ${e.body ?? ""}`;
    case "STATUS": return `changed status ${label(e.fromStatus)} → ${label(e.toStatus)}`;
    case "PROGRESS": return `reported ${e.progressPct}% progress${e.body ? ` — ${e.body}` : ""}`;
    case "COMMENT": return `commented: ${e.body}`;
    case "ATTACHMENT": return `attached ${e.body}`;
    case "EDITED": return `edited: ${e.body}`;
  }
}

/** Shared by the admin and the employee pages. `isAdmin` only toggles the extra admin controls; the server enforces the rules. */
export function TaskDetailView({ t, isAdmin }: { t: Detail; isAdmin: boolean }) {
  const done = t.status === "DONE";
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[t.status]}`}>{label(t.status)}</span>
          <span>Priority: {t.priority.toLowerCase()}</span>
          <span>Deadline: {t.dueDate ? t.dueDate.toISOString().slice(0, 10) : "none"}</span>
          {t.project && <span>Project: {t.project.code} · {t.project.name}</span>}
          {isAdmin && <span>Assignee: {t.assignee.name}</span>}
        </p>
        {t.description && <p className="mt-3 whitespace-pre-wrap text-sm">{t.description}</p>}
        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-bg-warm" aria-label={`Progress ${t.progressPct}%`}>
          <div className="h-full bg-accent" style={{ width: `${t.progressPct}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">{t.progressPct}% complete</p>
      </header>

      <section className="card p-5">
        <TaskControls taskId={t.id} progressPct={t.progressPct} done={done} isAdmin={isAdmin} priority={t.priority} dueDate={t.dueDate ? t.dueDate.toISOString().slice(0, 10) : ""} />
      </section>

      {t.documents.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold">Attachments</h2>
          <ul className="space-y-1 text-sm">
            {t.documents.map((d) => (
              <li key={d.id}><a className="text-accent-ink underline" href={`/api/tasks/${t.id}/attachments/${d.id}`}>{d.originalName}</a> <span className="text-xs text-muted">{Math.ceil(d.size / 1024)} KB · {stamp(d.createdAt)}</span></li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">History &amp; comments</h2>
        <ol className="space-y-3 text-sm">
          {[...t.events].reverse().map((e) => (
            <li key={e.id} className="border-l-2 border-line pl-3">
              <span className="font-medium">{e.actorName}</span> {describe(e)}
              <div className="text-xs text-muted">{stamp(e.createdAt)}</div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
