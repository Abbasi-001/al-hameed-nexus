import Link from "next/link";
import { requireUser } from "@/server/http";
import { HunterImport } from "@/components/hunter-import";
import { HunterTour } from "@/components/hunter-tour";

export const dynamic = "force-dynamic";

export default async function ClientHunterPage() {
  const user = await requireUser("sales.manage");
  return (
    <div className="fade-in mx-auto max-w-5xl space-y-6">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Client Hunter</h1>
          <HunterTour userId={user.id} />
        </div>
        <p className="text-sm text-muted">Bring in a prospect list you already have (from a spreadsheet, an exhibition list, a directory you are allowed to use). NEXUS checks it against your clients and leads and creates only the new ones as <Link href="/dashboard/leads" data-tour="leads-link" className="text-accent-ink hover:underline">Leads</Link>.</p>
      </header>
      <section data-tour="how" className="card space-y-2 p-5 text-sm text-muted">
        <p><b className="text-ink">How it works:</b> 1) paste or choose a CSV. 2) <b>Check list</b> shows what is new, what is already in NEXUS (same phone, email, or name + company) and what is invalid. 3) <b>Import</b> creates the new ones as leads with source “Client Hunter import”; nothing is created before you press it.</p>
        <p>Recognised columns: name, company, phone, email, city, interest, value. Up to 300 rows at a time. The score (0–100) only shows how complete and reachable the contact is; it does not predict who will buy. NEXUS does not search the internet or contact anyone.</p>
      </section>
      <section className="card p-5"><HunterImport /></section>
    </div>
  );
}