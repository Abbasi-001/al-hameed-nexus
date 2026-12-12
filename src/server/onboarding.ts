import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";

export const ONBOARDING_STEPS = [
  { key: "company", title: "Company profile", available: true },
  { key: "employees", title: "Employees", available: true },
  { key: "projects", title: "Existing projects", available: true },
  { key: "documents", title: "Business documents", available: false, note: "Upload business documents any time from Documents in the sidebar. Skip this step here." },
  { key: "gallery", title: "Construction gallery", available: false, note: "Upload site photos from Documents > Gallery category. Skip this step here." },
  { key: "ai", title: "AI configuration", available: false, note: "Add your AI provider under AI providers in the sidebar (optional). Skip this step here." },
] as const;

export type StepKey = (typeof ONBOARDING_STEPS)[number]["key"];
export type StepStatus = "PENDING" | "DONE" | "SKIPPED";

export async function onboardingState(client: PrismaClient = defaultDb) {
  const rows = await client.onboardingStep.findMany();
  const by = new Map(rows.map((r) => [r.key, r.status as StepStatus]));
  const steps = ONBOARDING_STEPS.map((s) => ({ ...s, status: by.get(s.key) ?? ("PENDING" as StepStatus) }));
  return { steps, complete: steps.every((s) => s.status !== "PENDING") };
}

/** Save and Continue (DONE) / Skip for Now (SKIPPED) / back to PENDING. Every step stays editable later. */
export async function setStepStatus(actor: { id: string; role: Role }, key: string, status: StepStatus, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "company.manage");
  if (!ONBOARDING_STEPS.some((s) => s.key === key)) throw new Error("Unknown onboarding step");
  if (!["PENDING", "DONE", "SKIPPED"].includes(status)) throw new Error("Invalid status");
  await client.onboardingStep.upsert({ where: { key }, update: { status }, create: { key, status } });
  await audit({ userId: actor.id, action: "onboarding.step", entity: "OnboardingStep", entityId: key, metadata: { status } }, client);
}
