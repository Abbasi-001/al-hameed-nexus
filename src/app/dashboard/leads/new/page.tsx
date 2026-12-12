import { requireUser } from "@/server/http";
import { DataForm } from "@/components/data-form";
import { leadFields } from "@/components/lead-fields";

export const dynamic = "force-dynamic";

export default async function NewLead() {
  await requireUser("sales.manage");
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New lead</h1>
      <section className="card p-5"><DataForm endpoint="/api/leads" fields={leadFields()} submit="Create lead" /></section>
    </div>
  );
}