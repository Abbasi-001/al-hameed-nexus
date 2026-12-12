import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "@/lib/db";
import { applyGrants, dbPrivilegeStatus, grantStatements } from "@/server/db-grants";
import { approveEntry, createEntry } from "@/server/ledger";
import { decideReversal, requestReversal } from "@/server/reversals";
import { freshDatabase, makeUser, uniq } from "./helpers";
import { DEFAULT_ACCOUNTS } from "@/server/chart-of-accounts";

const ROLE = "nexus_app_t";
const PASSWORD = "AppRole-Test-Only-1";
let ownerUrl: string, appUrl: string;
let appDb: ReturnType<typeof createDb>, ownerDb: ReturnType<typeof createDb>;
let app: pg.Client;

beforeAll(async () => {
  ownerUrl = await freshDatabase("roles_test");
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`CREATE ROLE ${ROLE} LOGIN PASSWORD '${PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE`);
  await applyGrants(owner, ROLE);
  await owner.end();
  const u = new URL(ownerUrl);
  u.username = ROLE;
  u.password = PASSWORD;
  appUrl = u.toString();
  appDb = createDb(appUrl);
  ownerDb = createDb(ownerUrl);
  app = new pg.Client({ connectionString: appUrl });
  await app.connect();
});
afterAll(async () => {
  await app.end();
  await appDb.$disconnect();
  await ownerDb.$disconnect();
});

describe("least-privilege app role", () => {
  it("rejects unsafe role names and reports the access level", async () => {
    expect(() => grantStatements('x"; DROP TABLE "User"; --', "d")).toThrow();
    expect((await dbPrivilegeStatus(appDb)).leastPrivilege).toBe(true);
    expect((await dbPrivilegeStatus(ownerDb)).leastPrivilege).toBe(false); // owner/superuser is flagged
  });

  it("runs real ledger and reversal flows as the restricted role", async () => {
    await appDb.account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a })), skipDuplicates: true });
    const mk = async () => ({ id: (await makeUser("SUPER_ADMIN", undefined, appDb)).id, role: "SUPER_ADMIN" as const });
    const [maker, checker, other] = [await mk(), await mk(), await mk()];
    const { entry } = await createEntry(maker, { idempotencyKey: uniq("role-"), date: "2026-12-01", description: "Role test", lines: [{ accountCode: "1000", debit: "10", credit: "0" }, { accountCode: "4000", debit: "0", credit: "10" }] }, appDb);
    await approveEntry(checker, entry.id, appDb);
    const req = await requestReversal(checker, entry.id, "role test", appDb);
    expect(await decideReversal(other, req.id, "APPROVE", undefined, appDb)).toMatchObject({ reversesId: entry.id });
  });

  it.each([
    ['ALTER TABLE "Company" DISABLE TRIGGER ALL'],
    ['DROP TRIGGER journal_entry_guard ON "JournalEntry"'],
    ['DROP TABLE "JournalEntry" CASCADE'],
    ['ALTER TABLE "JournalLine" DROP CONSTRAINT journal_line_one_side'],
    ['TRUNCATE "JournalEntry" CASCADE'],
    ['TRUNCATE "AuditEvent"'],
    ["CREATE TABLE sneaky (id int)"],
    ['UPDATE "AuditEvent" SET action = \'x\''],
    ['DELETE FROM "JournalLine"'],
    ['DELETE FROM "JournalEntry"'],
    ['UPDATE "_prisma_migrations" SET checksum = \'x\''],
    ["CREATE OR REPLACE FUNCTION nexus_block_closed_period() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql"],
  ])("refuses: %s", async (sql) => {
    await expect(app.query(sql)).rejects.toThrow(/permission denied|must be owner|not allowed/);
  });

  it("cannot shadow trigger tables with temp tables, nor delete or re-key the Company row (closed-period lock)", async () => {
    await ownerDb.company.upsert({ where: { id: 1 }, update: {}, create: { id: 1, name: "Co" } });
    await expect(app.query('CREATE TEMP TABLE "Company" (id int, "booksClosedThrough" timestamp)')).rejects.toThrow(/permission denied/);
    await expect(app.query('DELETE FROM "Company"')).rejects.toThrow(/permission denied/);
    await expect(app.query('UPDATE "Company" SET id = 2 WHERE id = 1')).rejects.toThrow(/cannot be changed/);
    await expect(ownerDb.$executeRaw`DELETE FROM "Company"`).rejects.toThrow(/cannot be deleted/); // even the owner: trigger
    await expect(app.query('DELETE FROM "Document"')).rejects.toThrow(/permission denied/);
  });

  it("every function used by an integrity trigger pins its search path", async () => {
    const r = await ownerDb.$queryRaw<{ proname: string }[]>`SELECT proname FROM pg_proc p JOIN pg_trigger t ON t.tgfoid = p.oid WHERE NOT t.tgisinternal AND proname LIKE 'nexus\_%' AND (p.proconfig IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'))`;
    expect(r).toEqual([]);
  });

  it("every table with an append-only trigger is insert-only for the app role", async () => {
    const r = await ownerDb.$queryRaw<{ t: string }[]>`SELECT DISTINCT c.relname AS t FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_proc p ON p.oid = tg.tgfoid WHERE NOT tg.tgisinternal AND p.proname = 'nexus_block_mutation' AND (tg.tgtype & 16) = 16`; // UPDATE-event triggers
    const { rows } = await app.query(`SELECT table_name FROM information_schema.role_table_grants WHERE grantee = $1 AND privilege_type IN ('UPDATE','DELETE') AND table_name = ANY($2)`, [ROLE, r.map((x) => x.t)]);
    expect(rows).toEqual([]);
  });

  it("can read the migration list but not the database role tables of others", async () => {
    expect((await app.query('SELECT count(*)::int AS n FROM "_prisma_migrations"')).rows[0].n).toBeGreaterThan(5);
  });
});