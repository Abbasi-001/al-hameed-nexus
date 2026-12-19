import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/server/http";
import { taskDetail } from "@/server/task-workflow";
import { TaskDetailView } from "@/components/task-detail-view";
import { ReportFooter } from "@/components/report-footer";

export const dynamic = "force-dynamic";

/** Employee view of ONE of their own tasks. Anyone else's task id gives 404. */
export default async function PortalTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "SUPER_ADMIN") redirect("/dashboard/tasks");
  const { id } = await params;
  const t = await taskDetail(user, id).catch(() => null);
  if (!t) notFound();
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-5 sm:p-8">
      <Link href="/portal" className="text-sm text-muted hover:text-ink">← My dashboard</Link>
      <TaskDetailView t={t} isAdmin={false} />
      <ReportFooter />
    </main>
  );
}
