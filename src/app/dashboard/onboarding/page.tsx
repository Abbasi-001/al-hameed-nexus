import Link from "next/link";
import { CheckCircle2, Circle, MinusCircle } from "lucide-react";
import { requireUser } from "@/server/http";
import { onboardingState } from "@/server/onboarding";
import { getCompany } from "@/server/company";
import { listEmployees } from "@/server/employees";
import { db } from "@/lib/db";
import { DataForm } from "@/components/data-form";
import { ActionButton } from "@/components/action-button";
import { LogoUpload } from "@/components/logo-upload";
import { companyFields, employeeFields, projectFields } from "@/components/field-sets";

export const dynamic = "force-dynamic";

const ICON = { DONE: CheckCircle2, SKIPPED: MinusCircle, PENDING: Circle } as const;

export default async function Onboarding() {
  const user = await requireUser("company.manage");
  const [state, company, employees, clients, projectCount] = await Promise.all([
    onboardingState(),
    getCompany(),
    listEmployees(user),
    db.client.findMany({ select: { id: true, fullName: true, code: true }, orderBy: { fullName: "asc" }, take: 500 }),
    db.project.count(),
  ]);
  const doneCount = state.steps.filter((s) => s.status !== "PENDING").length;

  return (
    <div className="fade-in mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Company onboarding</h1>
        <p className="text-sm text-muted">{doneCount} of {state.steps.length} steps handled. Every step can be skipped now and edited later — nothing is forced.</p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent transition-all" style={{ width: `${(doneCount / state.steps.length) * 100}%` }} /></div>
      </header>

      {state.steps.map((step, i) => {
        const Icon = ICON[step.status];
        return (
          <section key={step.key} className="card p-5" id={step.key}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Icon size={18} className={step.status === "DONE" ? "text-ok" : "text-muted"} /> Step {i + 1}: {step.title}
              </h2>
              <span className="text-xs uppercase tracking-wide text-muted">{step.status}</span>
            </div>

            {step.key === "company" && (
              <div className="mt-4 space-y-5">
                <LogoUpload hasLogo={Boolean(company?.logoPath)} />
                <DataForm endpoint="/api/company" method="PUT" fields={companyFields(company)} submit="Save company profile" />
                <div className="rounded-xl border border-line p-4">
                  <h3 className="text-sm font-semibold">Two-step sign-in policy</h3>
                  <p className="mb-3 text-xs text-muted">Who must enter an emailed code after their password. Needs working email delivery (see docs/email-and-2fa.md). Your own address must be verified first (Account security).</p>
                  <DataForm endpoint="/api/company/security" method="PUT" fields={[{ name: "twoFactorPolicy", label: "Require for", type: "select", defaultValue: company?.twoFactorPolicy ?? "OFF", options: [{ value: "OFF", label: "Nobody (each person may opt in)" }, { value: "ADMINS", label: "Administrators" }, { value: "EMPLOYEES", label: "Employees" }, { value: "ALL", label: "Everyone" }] }]} submit="Save policy" />
                </div>
                <div className="rounded-xl border border-line p-4">
                  <h3 className="text-sm font-semibold">Close accounting period</h3>
                  <p className="mb-3 text-xs text-muted">{company?.booksClosedThrough ? `Books are closed through ${company.booksClosedThrough.toISOString().slice(0, 10)}.` : "No period is closed yet."} Closing is permanent: no entry dated on or before the chosen day can be created or posted. Pending entries in that range must be approved or rejected first.</p>
                  <DataForm endpoint="/api/company/close-books" fields={[{ name: "through", label: "Close books through (date)", type: "date", required: true }]} submit="Close period" />
                </div>
              </div>
            )}

            {step.key === "employees" && (
              <div className="mt-4 space-y-5">
                {employees.length > 0 && (
                  <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                    {employees.map((e) => <li key={e.id} className="flex justify-between px-3 py-2"><span className="font-medium">{e.name}</span><span className="text-muted">{e.position ?? "—"} · {e.code}</span></li>)}
                  </ul>
                )}
                <DataForm endpoint="/api/employees" fields={employeeFields()} submit="Add employee" reset />
                <p className="text-xs text-muted">These are employee records. Login accounts for employees are created separately in a later phase.</p>
              </div>
            )}

            {step.key === "projects" && (
              <div className="mt-4 space-y-5">
                <p className="text-sm text-muted">{projectCount} project(s) recorded. <Link className="text-accent-ink hover:underline" href="/dashboard/projects">Open all projects</Link></p>
                <DataForm endpoint="/api/projects" fields={projectFields(clients)} submit="Add existing project" />
              </div>
            )}

            {!step.available && <p className="mt-3 text-sm text-muted">{"note" in step ? step.note : ""} You can skip it for now.</p>}

            <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
              {step.status !== "DONE" && step.available && <ActionButton variant="primary" endpoint="/api/onboarding" body={{ key: step.key, status: "DONE" }}>Save &amp; continue</ActionButton>}
              {step.status === "PENDING" && <ActionButton endpoint="/api/onboarding" body={{ key: step.key, status: "SKIPPED" }}>Skip for now</ActionButton>}
              {step.status !== "PENDING" && <ActionButton endpoint="/api/onboarding" body={{ key: step.key, status: "PENDING" }}>Reopen</ActionButton>}
            </div>
          </section>
        );
      })}

      {state.complete && <p className="rounded-xl bg-green-50 p-4 text-sm text-ok">Onboarding handled. <Link className="font-medium underline" href="/dashboard">Go to dashboard</Link></p>}
    </div>
  );
}
