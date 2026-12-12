import { requireUser } from "@/server/http";
import { DataForm } from "@/components/data-form";
import { clientFields } from "@/components/field-sets";

export const dynamic = "force-dynamic";

export default async function NewClient() {
  await requireUser("crm.manage");
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New client</h1>
      <section className="card p-5"><DataForm endpoint="/api/clients" fields={clientFields()} submit="Create client" /></section>
    </div>
  );
}
