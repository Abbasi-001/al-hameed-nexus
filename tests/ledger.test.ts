import { beforeAll, describe, expect, it } from "vitest";
import { db, ensureAccounts, makeUser, reverseVia, uniq } from "./helpers";
import { approveEntry, createEntry, trialBalance } from "@/server/ledger";
import { can, assertCan, ForbiddenError } from "@/lib/rbac";

const lines = (amount: string) => [
  { accountCode: "1000", debit: amount, credit: "0" },
  { accountCode: "4000", debit: "0", credit: amount },
];
const base = () => ({ idempotencyKey: uniq("idem-key-"), date: "2026-12-01", description: "Client advance payment", lines: lines("250000.50") });

let maker: { id: string; role: "SUPER_ADMIN" };
let checker: { id: string; role: "SUPER_ADMIN" };

beforeAll(async () => {
  await ensureAccounts();
  // DB rows are EMPLOYEE on purpose: the setup test requires that no Super Admin row exists yet.
  // The acting role (what the service authorizes against) is passed explicitly below.
  maker = { id: (await makeUser("EMPLOYEE")).id, role: "SUPER_ADMIN" };
  checker = { id: (await makeUser("EMPLOYEE")).id, role: "SUPER_ADMIN" };
});

describe("double-entry ledger", () => {
  it("rejects unbalanced entries and one-sided lines", async () => {
    await expect(createEntry(maker, { ...base(), lines: [{ accountCode: "1000", debit: "100", credit: "0" }, { accountCode: "4000", debit: "0", credit: "99.99" }] }, db)).rejects.toMatchObject({ code: "UNBALANCED" });
    await expect(createEntry(maker, { ...base(), lines: [{ accountCode: "1000", debit: "10", credit: "10" }, { accountCode: "4000", debit: "0", credit: "0" }] }, db)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("is exact to the paisa (no float drift)", async () => {
    const e = await createEntry(maker, { ...base(), lines: [{ accountCode: "1000", debit: "0.10", credit: "0" }, { accountCode: "1010", debit: "0.20", credit: "0" }, { accountCode: "4000", debit: "0", credit: "0.30" }] }, db);
    expect(e.entry.lines.map((l) => l.debit.toString())).toContain("0.2");
  });

  it("prevents duplicate payments via idempotency key (even concurrently)", async () => {
    const input = base();
    const results = await Promise.all(Array.from({ length: 6 }, () => createEntry(maker, input, db)));
    expect(new Set(results.map((r) => r.entry.id)).size).toBe(1);
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await db.journalEntry.count({ where: { idempotencyKey: input.idempotencyKey } })).toBe(1);
  });

  it("separates entry from approval and ignores pending entries in balances", async () => {
    const before = await trialBalance(db);
    const cash0 = before.find((r) => r.code === "1000")?.net ?? "0.00";
    const { entry } = await createEntry(maker, base(), db);
    await expect(approveEntry(maker, entry.id, db)).rejects.toBeInstanceOf(ForbiddenError); // maker cannot self-approve
    expect((await trialBalance(db)).find((r) => r.code === "1000")?.net ?? "0.00").toBe(cash0); // still pending
    await approveEntry(checker, entry.id, db);
    expect((await trialBalance(db)).find((r) => r.code === "1000")?.net).toBe((Number(cash0) + 250000.5).toFixed(2));
    await expect(approveEntry(checker, entry.id, db)).rejects.toMatchObject({ code: "STATE" }); // no double approve
  });

  it("reverses instead of deleting, once, and nets to zero", async () => {
    const { entry } = await createEntry(maker, { ...base(), lines: lines("777.00") }, db);
    await approveEntry(checker, entry.id, db);
    const rev = await reverseVia(entry.id, "entered in error");
    expect(rev.reversesId).toBe(entry.id);
    await expect(reverseVia(entry.id, "again")).rejects.toMatchObject({ code: "STATE" });
    expect(await db.journalEntry.findUnique({ where: { id: entry.id } })).not.toBeNull();
  });

  it("rolls back the whole entry when any line fails", async () => {
    const key = uniq("rollback-");
    await expect(createEntry(maker, { ...base(), idempotencyKey: key, lines: [{ accountCode: "1000", debit: "5", credit: "0" }, { accountCode: "9999", debit: "0", credit: "5" }] }, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.journalEntry.count({ where: { idempotencyKey: key } })).toBe(0);
  });

  it("employees and clients cannot post or approve", async () => {
    expect(can("EMPLOYEE", "finance.enter")).toBe(false);
    expect(() => assertCan("CLIENT", "finance.view")).toThrow(ForbiddenError);
    await expect(createEntry({ id: "x", role: "EMPLOYEE" as never }, base(), db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("database-enforced immutability (cannot be bypassed from the app)", () => {
  it("blocks edits/deletes of audit events", async () => {
    await db.auditEvent.create({ data: { action: "test.event" } });
    await expect(db.auditEvent.updateMany({ data: { action: "tampered" } })).rejects.toThrow();
    await expect(db.auditEvent.deleteMany({})).rejects.toThrow();
  });

  it("blocks editing posted entries and any line, and deleting entries", async () => {
    const { entry } = await createEntry(maker, { ...base(), lines: lines("42.00") }, db);
    await approveEntry(checker, entry.id, db);
    await expect(db.journalEntry.update({ where: { id: entry.id }, data: { description: "changed" } })).rejects.toThrow();
    await expect(db.journalEntry.delete({ where: { id: entry.id } })).rejects.toThrow();
    await expect(db.journalLine.updateMany({ where: { entryId: entry.id }, data: { debit: "1.00" } })).rejects.toThrow();
    await expect(db.journalLine.deleteMany({ where: { entryId: entry.id } })).rejects.toThrow();
  });

  it("refuses an unbalanced entry even when inserted directly with SQL-level access", async () => {
    const acc = await db.account.findFirstOrThrow({ where: { code: "1000" } });
    await expect(
      db.journalEntry.create({
        data: { txId: uniq("RAW-"), idempotencyKey: uniq("raw-key-"), date: new Date(), description: "raw", createdById: maker.id, lines: { create: [{ accountId: acc.id, debit: "10.00", credit: "0" }] } },
      }),
    ).rejects.toThrow();
  });
});
