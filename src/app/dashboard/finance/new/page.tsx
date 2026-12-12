import { requireUser } from "@/server/http";
import { db } from "@/lib/db";
import { EXPENSE_TYPES, INCOME_TYPES } from "@/server/finance";
import { EntryForm } from "@/components/entry-form";

export const dynamic = "force-dynamic";

export default async function NewEntry() {
  await requireUser("finance.enter");
  const projects = await db.project.findMany({ where: { status: { not: "CANCELLED" } }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" }, take: 500 });
  const opts = (o: Record<string, { label: string }>) => Object.entries(o).map(([value, v]) => ({ value, label: v.label }));
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New finance entry</h1>
      <section className="card p-5 sm:p-6">
        <EntryForm today={new Date().toISOString().slice(0, 10)} projects={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))} incomeTypes={opts(INCOME_TYPES)} expenseTypes={opts(EXPENSE_TYPES)} />
      </section>
    </div>
  );
}
