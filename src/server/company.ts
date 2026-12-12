import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { LedgerError } from "@/server/ledger";
import { removeStored, saveImage } from "@/lib/storage";

type Actor = { id: string; role: Role };

const tz = z.string().refine((v) => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "Unknown time zone");
const opt = z.string().trim().max(200).optional().transform((v) => (v ? v : null));

export const companySchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: opt,
  city: opt,
  country: opt,
  phone: opt,
  email: z.string().trim().email().optional().or(z.literal("")).transform((v) => (v ? v.toLowerCase() : null)),
  website: opt,
  registrationNo: opt,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "3-letter currency code").default("PKR"),
  financialYear: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Use MM-DD").default("07-01"),
  timeZone: tz.default("Asia/Karachi"),
  selfApprovalLimit: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Amount like 50000").optional(), // omitted => unchanged
});

export async function getCompany(client: PrismaClient = defaultDb) {
  return client.company.findUnique({ where: { id: 1 } });
}

export async function updateCompany(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "company.manage");
  const data = companySchema.parse(raw);
  const before = await client.company.findUnique({ where: { id: 1 }, select: { selfApprovalLimit: true } });
  const row = await client.company.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  // The self-approval limit weakens maker-checker, so its old and new values are always on record.
  await audit({ userId: actor.id, action: "company.updated", entity: "Company", entityId: "1", metadata: { selfApprovalLimit: { from: String(before?.selfApprovalLimit ?? ""), to: String(row.selfApprovalLimit) } } }, client);
  return row;
}

/** Logo is uploaded by the administrator; the app never ships or invents one. */
export async function setCompanyLogo(actor: Actor, bytes: Uint8Array, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "company.manage");
  const rel = await saveImage(bytes, "logos");
  const prev = await client.company.findUnique({ where: { id: 1 }, select: { logoPath: true } });
  await client.company.upsert({ where: { id: 1 }, update: { logoPath: rel }, create: { id: 1, name: "Al-Hameed Construction", logoPath: rel } });
  await removeStored(prev?.logoPath);
  await audit({ userId: actor.id, action: "company.logo_uploaded", entity: "Company", entityId: "1" }, client);
  return rel;
}

const closeSchema = z.object({ through: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD") });

/** Close the books through a day. Forward-only (a closed period can never be reopened here) and never in the future. */
export async function closeBooksThrough(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "company.manage");
  const { through } = closeSchema.parse(raw);
  const day = new Date(`${through}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime())) throw new LedgerError("Invalid date", "INVALID");
  if (day.getTime() > Date.now()) throw new LedgerError("Books cannot be closed through a future date", "INVALID");
  return client.$transaction(async (tx) => {
    await tx.company.upsert({ where: { id: 1 }, update: {}, create: { id: 1, name: "Al-Hameed Construction" } });
    // Row lock serialises concurrent closers; the DB trigger additionally refuses any decrease.
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = 1 FOR UPDATE`;
    const cur = await tx.company.findUnique({ where: { id: 1 }, select: { booksClosedThrough: true } });
    if (cur?.booksClosedThrough && day.getTime() <= cur.booksClosedThrough.getTime()) throw new LedgerError("The books are already closed through that date; a closed period cannot be reopened", "STATE");
    // Close first, then count: an insert racing with us is blocked by the trigger, so nothing can slip in behind the count.
    await tx.company.update({ where: { id: 1 }, data: { booksClosedThrough: day } });
    const pending = await tx.journalEntry.count({ where: { status: "PENDING_APPROVAL", date: { lt: new Date(day.getTime() + 86_400_000) } } });
    if (pending > 0) throw new LedgerError(`${pending} pending entr${pending === 1 ? "y is" : "ies are"} dated in this period; approve or reject them first`, "STATE"); // rolls the close back
    await audit({ userId: actor.id, action: "company.books_closed", entity: "Company", entityId: "1", metadata: { through, previous: cur?.booksClosedThrough?.toISOString().slice(0, 10) ?? null } }, tx);
    return { through };
  });
}