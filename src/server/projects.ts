import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toDecimalString, toMinor } from "@/lib/money";
import { nextCode } from "@/server/codes";

type Actor = { id: string; role: Role };
const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Amount like 1500000 or 1500000.50").default("0");
const date = z.string().optional().transform((v) => (v ? new Date(v) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), "Invalid date");

export const projectSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    clientId: z.string().optional().transform((v) => (v ? v : null)),
    siteLocation: opt(),
    contractValue: money,
    budget: money,
    startDate: date,
    expectedEnd: date,
    managerName: opt(100),
    status: z.enum(["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"]).default("PLANNING"),
    baselinePct: z.coerce.number().int().min(0).max(100).default(0),
  })
  .refine((v) => !v.startDate || !v.expectedEnd || v.expectedEnd >= v.startDate, { message: "Expected completion is before the start date", path: ["expectedEnd"] });

export class ProjectError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "STATE") {
    super(message);
    this.name = "ProjectError";
  }
}

/** Progress is DERIVED: approved milestone weight / total weight, else the admin's recorded baseline. Never free-typed, never AI-invented. */
export function computeProgress(milestones: { weight: number; status: string }[], baselinePct: number): number {
  const total = milestones.reduce((s, m) => s + m.weight, 0);
  if (total === 0) return baselinePct;
  const done = milestones.filter((m) => m.status === "APPROVED").reduce((s, m) => s + m.weight, 0);
  return Math.round((done * 100) / total);
}

async function recordProgress(tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0], projectId: string, reason: string, userId: string) {
  const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, include: { milestones: true } });
  const pct = computeProgress(p.milestones, p.baselinePct);
  if (pct !== p.progressPct || reason.startsWith("Opening")) {
    await tx.project.update({ where: { id: projectId }, data: { progressPct: pct } });
    await tx.progressHistory.create({ data: { projectId, pct, reason, userId } });
  }
  return pct;
}

export async function createProject(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.manage");
  const data = projectSchema.parse(raw);
  return client.$transaction(async (tx) => {
    if (data.clientId && !(await tx.client.findUnique({ where: { id: data.clientId } }))) throw new ProjectError("Client not found", "NOT_FOUND");
    const p = await tx.project.create({ data: { ...data, code: await nextCode(tx, "PR") } });
    await recordProgress(tx, p.id, "Opening progress entered by administrator", actor.id);
    await audit({ userId: actor.id, action: "project.created", entity: "Project", entityId: p.id }, tx);
    return tx.project.findUniqueOrThrow({ where: { id: p.id } }); // fresh row incl. derived progress
  });
}

export async function updateProject(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.manage");
  const data = projectSchema.parse(raw);
  return client.$transaction(async (tx) => {
    if (!(await tx.project.findUnique({ where: { id } }))) throw new ProjectError("Project not found", "NOT_FOUND");
    const p = await tx.project.update({ where: { id }, data });
    await recordProgress(tx, id, "Baseline changed by administrator", actor.id);
    await audit({ userId: actor.id, action: "project.updated", entity: "Project", entityId: id }, tx);
    return tx.project.findUniqueOrThrow({ where: { id: p.id } });
  });
}

export async function addMilestone(actor: Actor, projectId: string, title: string, weight: number, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.manage");
  const input = z.object({ title: z.string().trim().min(2).max(150), weight: z.coerce.number().int().min(1).max(100) }).parse({ title, weight });
  return client.$transaction(async (tx) => {
    if (!(await tx.project.findUnique({ where: { id: projectId } }))) throw new ProjectError("Project not found", "NOT_FOUND");
    const m = await tx.milestone.create({ data: { projectId, ...input } });
    await recordProgress(tx, projectId, `Milestone added: ${input.title}`, actor.id);
    await audit({ userId: actor.id, action: "milestone.added", entity: "Milestone", entityId: m.id }, tx);
    return m;
  });
}

export async function approveMilestone(actor: Actor, milestoneId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.manage");
  return client.$transaction(async (tx) => {
    const m = await tx.milestone.findUnique({ where: { id: milestoneId } });
    if (!m) throw new ProjectError("Milestone not found", "NOT_FOUND");
    const r = await tx.milestone.updateMany({ where: { id: milestoneId, status: "PLANNED" }, data: { status: "APPROVED", approvedById: actor.id, approvedAt: new Date() } });
    if (r.count !== 1) throw new ProjectError("Milestone already approved", "STATE");
    const pct = await recordProgress(tx, m.projectId, `Milestone approved: ${m.title}`, actor.id);
    await audit({ userId: actor.id, action: "milestone.approved", entity: "Milestone", entityId: milestoneId, metadata: { progress: pct } }, tx);
    return pct;
  });
}

export async function assignEmployee(actor: Actor, projectId: string, employeeId: string, roleRaw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.manage");
  const role = z.string().trim().max(80).optional().transform((v) => v || null).parse(roleRaw ?? undefined);
  return client.$transaction(async (tx) => {
    if (!(await tx.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new ProjectError("Project not found", "NOT_FOUND");
    const emp = await tx.employee.findUnique({ where: { id: employeeId }, select: { status: true, name: true } });
    if (!emp) throw new ProjectError("Employee not found", "NOT_FOUND");
    if (emp.status !== "ACTIVE") throw new ProjectError("Only active employees can be assigned", "STATE");
    const existing = await tx.projectAssignment.findUnique({ where: { projectId_employeeId: { projectId, employeeId } } });
    if (existing && !existing.endedAt) throw new ProjectError("Employee is already assigned to this project", "STATE");
    const a = existing
      ? await tx.projectAssignment.update({ where: { id: existing.id }, data: { endedAt: null, assignedAt: new Date(), role, assignedBy: actor.id } })
      : await tx.projectAssignment.create({ data: { projectId, employeeId, role, assignedBy: actor.id } });
    await audit({ userId: actor.id, action: "project.employee_assigned", entity: "Project", entityId: projectId, metadata: { employeeId } }, tx);
    return a;
  });
}

export async function unassignEmployee(actor: Actor, projectId: string, employeeId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.manage");
  const r = await client.projectAssignment.updateMany({ where: { projectId, employeeId, endedAt: null }, data: { endedAt: new Date() } });
  if (r.count !== 1) throw new ProjectError("Assignment not found", "NOT_FOUND");
  await audit({ userId: actor.id, action: "project.employee_unassigned", entity: "Project", entityId: projectId, metadata: { employeeId } }, client);
}

export async function projectTeam(actor: Actor, projectId: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.view");
  const [team, candidates] = await Promise.all([
    client.projectAssignment.findMany({ where: { projectId, endedAt: null }, orderBy: { assignedAt: "asc" }, include: { employee: { select: { id: true, code: true, name: true, position: true } } } }),
    client.employee.findMany({ where: { status: "ACTIVE", assignments: { none: { projectId, endedAt: null } } }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  return { team, candidates };
}

export interface ProjectQuery { q?: string; status?: string; page?: number; pageSize?: number }

export async function listProjects(actor: Actor, q: ProjectQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.view");
  const pageSize = Math.min(Math.max(q.pageSize ?? 20, 1), 100);
  const page = Math.max(q.page ?? 1, 1);
  const where = {
    ...(q.status && ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"].includes(q.status) ? { status: q.status as "ACTIVE" } : {}),
    ...(q.q?.trim() ? { OR: ["name", "code", "siteLocation"].map((f) => ({ [f]: { contains: q.q!.trim(), mode: "insensitive" as const } })) } : {}),
  };
  const [total, items] = await Promise.all([
    client.project.count({ where }),
    client.project.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: { client: { select: { fullName: true, code: true } } } }),
  ]);
  return { total, page, pageSize, pages: Math.max(Math.ceil(total / pageSize), 1), items };
}

/** Workspace overview: project + milestones + history + financials from POSTED ledger entries for this project. */
export async function getProjectWorkspace(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "projects.view");
  const project = await client.project.findUnique({
    where: { id },
    include: { client: true, milestones: { orderBy: { createdAt: "asc" } }, history: { orderBy: { at: "desc" }, take: 50 } },
  });
  if (!project) return null;
  const [fin] = await client.$queryRaw<{ income: string; expense: string }[]>`
    SELECT COALESCE(SUM(CASE WHEN a.type = 'INCOME' THEN l.credit - l.debit END),0)::text AS income,
           COALESCE(SUM(CASE WHEN a.type = 'EXPENSE' THEN l.debit - l.credit END),0)::text AS expense
    FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" AND e.status = 'POSTED' AND e."projectId" = ${id}
    JOIN "Account" a ON a.id = l."accountId"`;
  const income = toMinor(fin?.income ?? "0");
  const expense = toMinor(fin?.expense ?? "0");
  const budget = toMinor(project.budget.toString());
  const contract = toMinor(project.contractValue.toString());
  return {
    project,
    financials: {
      income: toDecimalString(income),
      expense: toDecimalString(expense),
      profit: toDecimalString(income - expense),
      budget: toDecimalString(budget),
      budgetUsedPct: budget > 0n ? Number((expense * 10000n) / budget) / 100 : null,
      contractValue: toDecimalString(contract),
      overBudget: budget > 0n && expense > budget,
    },
  };
}
