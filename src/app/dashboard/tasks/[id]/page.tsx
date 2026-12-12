import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/http";
import { taskDetail } from "@/server/task-workflow";
import { TaskDetailView } from "@/components/task-detail-view";

export const dynamic = "force-dynamic";

export default async function AdminTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("tasks.manage");
  const { id } = await params;
  const t = await taskDetail(user, id).catch(() => null);
  if (!t) notFound();
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-4">
      <Link href="/dashboard/tasks" className="text-sm text-muted hover:text-ink">← All tasks</Link>
      <TaskDetailView t={t} isAdmin />
    </div>
  );
}
