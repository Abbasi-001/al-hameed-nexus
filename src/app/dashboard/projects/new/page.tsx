import { requireUser } from "@/server/http";
import { db } from "@/lib/db";
import { DataForm } from "@/components/data-form";
import { projectFields } from "@/components/field-sets";

export const dynamic = "force-dynamic";

export default async function NewProject() {
  await requireUser("projects.manage");
  const clients = await db.client.findMany({ select: { id: true, fullName: true, code: true }, orderBy: { fullName: "asc" }, take: 500 });
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New project</h1>
      <section className="card p-5"><DataForm endpoint="/api/projects" fields={projectFields(clients)} submit="Create project" /></section>
    </div>
  );
}
