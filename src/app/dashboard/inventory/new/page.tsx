import { requireUser } from "@/server/http";
import { DataForm } from "@/components/data-form";
import { materialFields } from "@/components/material-fields";

export const dynamic = "force-dynamic";

export default async function NewMaterial() {
  await requireUser("inventory.manage");
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New material</h1>
      <section className="card p-5"><DataForm endpoint="/api/inventory/materials" fields={materialFields()} submit="Create material" /></section>
    </div>
  );
}