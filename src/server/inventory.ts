import { z } from "zod";
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { parseQuantity } from "@/lib/quote-math";
import { nextCode } from "@/server/codes";

type Actor = { id: string; role: Role };

export class InventoryError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "STATE" | "INVALID") {
    super(message);
    this.name = "InventoryError";
  }
}

const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const materialSchema = z.object({
  name: z.string().trim().min(2).max(120),
  unit: z.string().trim().min(1).max(20),
  category: opt(60),
  reorderLevel: z.string().trim().optional().transform((v) => v ?? ""),
  notes: opt(1000),
  active: z.union([z.boolean(), z.enum(["true", "false"])]).optional().transform((v) => v === undefined ? true : v === true || v === "true"),
});

export const movementSchema = z.object({
  materialId: z.string().min(1),
  kind: z.enum(["RECEIVE", "ISSUE", "ADJUST_UP", "ADJUST_DOWN"]),
  quantity: z.string().trim(),
  projectId: z.string().optional().transform((v) => (v ? v : null)),
  unitCost: z.string().trim().regex(/^\d{1,13}(\.\d{1,2})?$/, "Cost like 1250 or 1250.50").optional().or(z.literal("")).transform((v) => (v ? v : null)),
  note: opt(300),
  requestId: z.string().trim().min(8).max(64).optional().or(z.literal("")).transform((v) => (v ? v : null)),
});

/** "12" or "12.5" (3 decimals) -> thousandths; 0 means "no alert". */
function reorderMilli(v: string): number {
  if (!v) return 0;
  try { return parseQuantity(v); } catch { throw new InventoryError("Reorder level like 50 or 12.5", "INVALID"); }
}

export async function createMaterial(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const d = materialSchema.parse(raw);
  const reorder = reorderMilli(d.reorderLevel);
  return client.$transaction(async (tx) => {
    const m = await tx.material.create({ data: { code: await nextCode(tx, "MT"), name: d.name, unit: d.unit, category: d.category, reorderMilli: reorder, notes: d.notes, createdById: actor.id } });
    await audit({ userId: actor.id, action: "material.created", entity: "Material", entityId: m.id }, tx);
    return m;
  });
}

export async function updateMaterial(actor: Actor, id: string, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const d = materialSchema.parse(raw);
  const reorder = reorderMilli(d.reorderLevel);
  return client.$transaction(async (tx) => {
    const cur = await tx.material.findUnique({ where: { id }, select: { unit: true, name: true, category: true } });
    if (!cur) throw new InventoryError("Material not found", "NOT_FOUND");
    // The unit cannot change once stock history exists (it would silently change what every past quantity means).
    if (cur.unit !== d.unit && (await tx.stockMovement.count({ where: { materialId: id } })) > 0) throw new InventoryError("The unit cannot be changed after stock has moved", "STATE");
    const m = await tx.material.update({ where: { id }, data: { name: d.name, unit: d.unit, category: d.category, reorderMilli: reorder, notes: d.notes, active: d.active } });
    await audit({ userId: actor.id, action: "material.updated", entity: "Material", entityId: id, metadata: { active: d.active, before: { name: cur.name, unit: cur.unit, category: cur.category }, after: { name: d.name, unit: d.unit, category: d.category } } }, tx);
    return m;
  });
}

export async function recordMovement(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const d = movementSchema.parse(raw);
  let milli: number;
  try { milli = parseQuantity(d.quantity); } catch (e) { throw new InventoryError(e instanceof Error ? e.message : "Invalid quantity", "INVALID"); }
  const kind = d.kind === "RECEIVE" ? "RECEIVE" : d.kind === "ISSUE" ? "ISSUE" : "ADJUST";
  const delta = d.kind === "RECEIVE" || d.kind === "ADJUST_UP" ? milli : -milli;
  if (kind === "ADJUST" && !d.note) throw new InventoryError("Say why the stock is being adjusted", "INVALID");
  if (kind === "ISSUE" && !d.projectId && !d.note) throw new InventoryError("Choose the project this stock is issued to, or write where it went", "INVALID");
  if (d.unitCost && kind !== "RECEIVE") throw new InventoryError("Unit cost applies to received stock only", "INVALID");
  if (d.projectId && kind !== "ISSUE") throw new InventoryError("A project can only be chosen when issuing stock", "INVALID");
  try {
    return await client.$transaction(async (tx) => {
      if (d.requestId) {
        const again = await tx.stockMovement.findUnique({ where: { requestId: d.requestId } });
        if (again) return sameRequest(again, d, delta, actor.id); // same request already recorded (double click / retry)
      }
      if (d.projectId) {
        const p = await tx.project.findUnique({ where: { id: d.projectId }, select: { status: true } });
        if (!p) throw new InventoryError("Project not found", "NOT_FOUND");
        if (p.status === "COMPLETED" || p.status === "CANCELLED") throw new InventoryError("Stock cannot be issued to a completed or cancelled project", "STATE");
      }
      const mat = await tx.material.findUnique({ where: { id: d.materialId }, select: { active: true } });
      if (!mat) throw new InventoryError("Material not found", "NOT_FOUND");
      if (!mat.active) throw new InventoryError("This material is inactive", "STATE");
      // Friendly early check; the database trigger is the authority (it locks the material row, so a concurrent loser is refused too).
      if (delta < 0) {
        const have = (await tx.stockMovement.aggregate({ where: { materialId: d.materialId }, _sum: { delta: true } }))._sum.delta ?? 0;
        if (have + delta < 0) throw new InventoryError(`Not enough stock: ${have / 1000} on hand`, "STATE");
      }
      const mv = await tx.stockMovement.create({ data: { materialId: d.materialId, kind, delta, projectId: d.projectId, unitCost: d.unitCost, note: d.note, requestId: d.requestId, createdById: actor.id } });
      await audit({ userId: actor.id, action: `stock.${d.kind.toLowerCase()}`, entity: "Material", entityId: d.materialId, metadata: { movementId: mv.id, kind, delta, projectId: d.projectId, unitCost: d.unitCost, note: d.note } }, tx);
      return mv;
    });
  } catch (e) {
    // Prisma reports the trigger's refusal (restrict_violation) as a foreign-key error (P2003); material and project were validated above, so for a withdrawal it means the stock guard.
    if ((e as { code?: string }).code === "P2003" && delta < 0) throw new InventoryError("Not enough stock for this movement", "STATE");
    if ((e as { code?: string }).code === "P2002" && d.requestId) {
      const prior = await client.stockMovement.findUnique({ where: { requestId: d.requestId } }); // lost a race with the same request
      if (prior) return sameRequest(prior, d, delta, actor.id);
    }
    throw e;
  }
}

/** A retried request returns the stored movement only if it is really the same request; a reused key with different content is refused. */
function sameRequest<T extends { materialId: string; delta: number; kind: string; projectId: string | null; createdById: string }>(stored: T, d: z.infer<typeof movementSchema>, delta: number, userId: string): T {
  const kind = d.kind === "RECEIVE" ? "RECEIVE" : d.kind === "ISSUE" ? "ISSUE" : "ADJUST";
  if (stored.materialId !== d.materialId || stored.delta !== delta || stored.kind !== kind || stored.projectId !== d.projectId || stored.createdById !== userId) {
    throw new InventoryError("This request id was already used for a different movement. Reload the page and try again.", "STATE");
  }
  return stored;
}

export interface MaterialQuery { q?: string; low?: boolean; includeInactive?: boolean }

export async function listMaterials(actor: Actor, q: MaterialQuery = {}, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const w: Prisma.MaterialWhereInput = q.includeInactive ? {} : { active: true };
  const term = q.q?.trim();
  if (term) w.OR = [{ name: { contains: term, mode: "insensitive" } }, { code: { contains: term, mode: "insensitive" } }, { category: { contains: term, mode: "insensitive" } }];
  const [mats, sums] = await Promise.all([
    client.material.findMany({ where: w, orderBy: { name: "asc" }, take: 1000 }),
    client.stockMovement.groupBy({ by: ["materialId"], _sum: { delta: true } }),
  ]);
  const bal = new Map(sums.map((s) => [s.materialId, s._sum.delta ?? 0]));
  const rows = mats.map((m) => { const onHand = bal.get(m.id) ?? 0; return { ...m, onHandMilli: onHand, low: m.reorderMilli > 0 && onHand <= m.reorderMilli }; });
  return q.low ? rows.filter((r) => r.low) : rows;
}

export async function getMaterial(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const m = await client.material.findUnique({ where: { id } });
  if (!m) return null;
  const [sum, movements] = await Promise.all([
    client.stockMovement.aggregate({ where: { materialId: id }, _sum: { delta: true } }),
    client.stockMovement.findMany({ where: { materialId: id }, orderBy: { createdAt: "desc" }, take: 200, include: { project: { select: { id: true, code: true, name: true } } } }),
  ]);
  const onHandMilli = sum._sum.delta ?? 0;
  return { ...m, onHandMilli, low: m.reorderMilli > 0 && onHandMilli <= m.reorderMilli, movements };
}

export const fmtQty = (milli: number) => (milli / 1000).toString();
export async function projectOptions(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "inventory.manage");
  const ps = await client.project.findMany({ where: { status: { in: ["PLANNING", "ACTIVE", "ON_HOLD"] } }, orderBy: { createdAt: "desc" }, take: 500, select: { id: true, code: true, name: true } });
  return ps.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
}
