import { requireUser } from "@/server/http";
import { quotationParties } from "@/server/quotations";
import { QuotationForm } from "@/components/quotation-form";

export const dynamic = "force-dynamic";

export default async function NewQuotation() {
  const user = await requireUser("sales.manage");
  const parties = await quotationParties(user);
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New quotation</h1>
      <section className="card p-5"><QuotationForm endpoint="/api/quotations" parties={parties} submit="Save as draft" /></section>
    </div>
  );
}