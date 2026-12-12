import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { nextCode } from "@/server/codes";
import { leadSchema, SalesError } from "@/server/leads";
import { emailKey, MAX_PROSPECT_CHARS, MAX_PROSPECT_ROWS, nameKey, phoneKey, prospectScore, prospectScoreWhy, readProspects } from "@/lib/prospects";

type Actor = { id: string; role: Role };
export const SOURCE = "Client Hunter import";
const inputSchema = z.object({ csv: z.string().min(1, "Paste prospects first").max(MAX_PROSPECT_CHARS, "Too much text: import at most 200,000 characters at a time") });

export type RowState = "NEW" | "DUPLICATE_EXISTING" | "DUPLICATE_IN_FILE" | "INVALID";
export interface AnalysedRow { line: number; name: string; company: string; phone: string; email: string; state: RowState; reason?: string; score: number; scoreWhy: string; matches?: string[] }

type Db = Pick<PrismaClient, "$queryRaw">;
interface Known { code: string; name: string; company: string | null; phone: string | null; email: string | null }

/** Load only the existing clients/leads that could match the pasted rows (by last 7 phone digits, e-mail or lower-cased name), not the whole tables. */
async function candidates(db: Db, rows: { phone: string; email: string; name: string }[]): Promise<Known[]> {
  const phones = [...new Set(rows.map((r) => phoneKey(r.phone)).filter((k): k is string => Boolean(k)).map((k) => k.slice(-7)))];
  const emails = [...new Set(rows.map((r) => emailKey(r.email)).filter((k): k is string => Boolean(k)))];
  const names = [...new Set(rows.map((r) => r.name.trim().toLowerCase()).filter(Boolean))];
  if (!phones.length && !emails.length && !names.length) return [];
  const [c, l] = await Promise.all([
    db.$queryRaw<Known[]>`SELECT code, "fullName" AS name, company, phone, email FROM "Client"
      WHERE right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 7) = ANY(${phones}) OR lower(coalesce(email,'')) = ANY(${emails}) OR lower("fullName") = ANY(${names})`,
    db.$queryRaw<Known[]>`SELECT code, name, company, phone, email FROM "Lead"
      WHERE right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 7) = ANY(${phones}) OR lower(coalesce(email,'')) = ANY(${emails}) OR lower(name) = ANY(${names})`,
  ]);
  return [...c, ...l];
}

/** Classify pasted rows against clients, leads and each other. Writes nothing. */
async function analyse(db: Db, csv: string) {
  const parsed = readProspects(csv);
  if (parsed.error) throw new SalesError(parsed.error, "INVALID");
  if (parsed.rows.length > MAX_PROSPECT_ROWS) throw new SalesError(`Import at most ${MAX_PROSPECT_ROWS} rows at a time (you pasted ${parsed.rows.length})`, "INVALID");

  const known = await candidates(db, parsed.rows);
  const byPhone = new Map<string, string>(); const byEmail = new Map<string, string>(); const byName = new Map<string, string>();
  for (const e of known) {
    const p = phoneKey(e.phone); if (p && !byPhone.has(p)) byPhone.set(p, e.code);
    const m = emailKey(e.email); if (m && !byEmail.has(m)) byEmail.set(m, e.code);
    const n = nameKey(e.name, e.company); if (n && !byName.has(n)) byName.set(n, e.code);
  }
  const seen = new Set<string>();
  const rows: AnalysedRow[] = parsed.rows.map((r) => {
    const base = { line: r.line, name: r.name, company: r.company, phone: r.phone, email: r.email, score: prospectScore(r), scoreWhy: prospectScoreWhy(r) };
    const v = leadSchema.safeParse({ name: r.name, company: r.company, phone: r.phone, email: r.email, city: r.city, interest: r.interest, estimatedValue: r.estimatedValue, source: SOURCE, status: "NEW" });
    if (!v.success) return { ...base, state: "INVALID" as const, reason: v.error.issues.map((i) => `${i.path.join(".") || "row"}: ${i.message}`).join("; ").slice(0, 200) };
    const keys = [phoneKey(r.phone) && `p:${phoneKey(r.phone)}`, emailKey(r.email) && `e:${emailKey(r.email)}`, nameKey(r.name, r.company) && `n:${nameKey(r.name, r.company)}`].filter((k): k is string => Boolean(k));
    const matches = [...new Set([byPhone.get(phoneKey(r.phone) ?? ""), byEmail.get(emailKey(r.email) ?? ""), byName.get(nameKey(r.name, r.company) ?? "")].filter((x): x is string => Boolean(x)))];
    if (matches.length) return { ...base, state: "DUPLICATE_EXISTING" as const, matches, reason: `Already in NEXUS as ${matches.join(", ")}` };
    if (keys.some((k) => seen.has(k))) return { ...base, state: "DUPLICATE_IN_FILE" as const, reason: "Same phone, email or name+company appears earlier in this list" };
    keys.forEach((k) => seen.add(k));
    return { ...base, state: "NEW" as const };
  });
  const count = (s: RowState) => rows.filter((r) => r.state === s).length;
  return { parsed, preview: { ignoredColumns: parsed.ignoredColumns, total: rows.length, counts: { new: count("NEW"), duplicateExisting: count("DUPLICATE_EXISTING"), duplicateInFile: count("DUPLICATE_IN_FILE"), invalid: count("INVALID") }, rows } };
}

/** Check pasted prospects against clients, leads and each other. Writes nothing. */
export async function previewProspects(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  return (await analyse(client, inputSchema.parse(raw).csv)).preview;
}

/** Create a Lead for every NEW row, all-or-nothing, with one audit entry. The duplicate check is repeated inside the transaction under a lock, so two simultaneous imports of the same list cannot both create it. */
export async function importProspects(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "sales.manage");
  const { csv } = inputSchema.parse(raw);
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('client-hunter-import'))`;
    const { parsed, preview } = await analyse(tx, csv);
    const fresh = parsed.rows.filter((r) => preview.rows.find((x) => x.line === r.line)?.state === "NEW");
    const codes: string[] = [];
    for (const r of fresh) {
      const data = leadSchema.parse({ name: r.name, company: r.company, phone: r.phone, email: r.email, city: r.city, interest: r.interest, estimatedValue: r.estimatedValue, source: SOURCE, status: "NEW" });
      const l = await tx.lead.create({ data: { ...data, code: await nextCode(tx, "LD"), createdById: actor.id } });
      codes.push(l.code);
    }
    if (codes.length) await audit({ userId: actor.id, action: "leads.imported", entity: "Lead", metadata: { created: codes.length, skippedDuplicates: preview.counts.duplicateExisting + preview.counts.duplicateInFile, invalid: preview.counts.invalid } }, tx);
    return { created: codes.length, codes, preview };
  }, { timeout: 30000 });
}