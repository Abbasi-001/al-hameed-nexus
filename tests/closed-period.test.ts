import { beforeAll, describe, expect, it } from "vitest";
import { db, ensureAccounts, makeUser, reverseVia, uniq } from "./helpers";
import { closeBooksThrough } from "@/server/company";
import { approveEntry } from "@/server/ledger";
import { recordQuickEntry } from "@/server/finance";
import { ForbiddenError } from "@/lib/rbac";

// Dates in 2000 so that closing the books here cannot interfere with other test files that use current dates.
let admin: { id: string; role: "SUPER_ADMIN" };
let admin2: { id: string; role: "SUPER_ADMIN" };
const entry = (date: string, over: Record<string, unknown> = {}) => ({ kind: "expense", type: "MATERIAL", method: "CASH", amount: "100", date, description: "closed-period probe", idempotencyKey: uniq("cp-"), ...over });

beforeAll(async () => {
  await ensureAccounts();
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  admin2 = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("idempotency key integrity", () => {
  it("same key + same content replays; same key + different content is refused", async () => {
    const e = entry("2000-03-01");
    const first = await recordQuickEntry(admin, e, db);
    await expect(recordQuickEntry(admin, e, db)).resolves.toMatchObject({ duplicate: true });
    await expect(recordQuickEntry(admin, { ...e, amount: "999" }, db)).rejects.toMatchObject({ code: "STATE" });
    await expect(recordQuickEntry(admin, { ...e, description: "something else entirely" }, db)).rejects.toMatchObject({ code: "STATE" });
    expect(first.entry.id).toBeTruthy();
  });
});

describe("closed accounting period", () => {
  it("blocks entries and postings dated inside a closed period, forward-only, with audit", async () => {
    const early = await recordQuickEntry(admin, entry("2000-01-05"), db);
    // A pending entry inside the range must be dealt with first.
    await expect(closeBooksThrough(admin, { through: "2000-01-31" }, db)).rejects.toMatchObject({ code: "STATE" });
    await approveEntry(admin2, early.entry.id, db);

    await expect(closeBooksThrough({ id: admin.id, role: "EMPLOYEE" }, { through: "2000-01-31" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(closeBooksThrough(admin, { through: "31/01/2000" }, db)).rejects.toThrow();
    await expect(closeBooksThrough(admin, { through: "2999-01-01" }, db)).rejects.toMatchObject({ code: "INVALID" });
    await expect(closeBooksThrough(admin, { through: "2000-01-31" }, db)).resolves.toEqual({ through: "2000-01-31" });

    // New entries inside the closed range are refused (boundary day included); the day after is fine.
    await expect(recordQuickEntry(admin, entry("2000-01-20"), db)).rejects.toMatchObject({ code: "STATE" });
    await expect(recordQuickEntry(admin, entry("2000-01-31"), db)).rejects.toMatchObject({ code: "STATE" });
    await expect(recordQuickEntry(admin, entry("2000-02-01"), db)).resolves.toMatchObject({ duplicate: false });

    // Cannot be reopened or shortened.
    await expect(closeBooksThrough(admin, { through: "2000-01-15" }, db)).rejects.toMatchObject({ code: "STATE" });
    await expect(closeBooksThrough(admin, { through: "2000-01-31" }, db)).rejects.toMatchObject({ code: "STATE" });

    // A reversal is dated "today", so correcting a closed-period posting is still possible.
    await expect(reverseVia(early.entry.id, "correction after close")).resolves.toMatchObject({ status: "POSTED" });

    // A time of day on the closing day cannot sneak through (service layer).
    await expect(recordQuickEntry(admin, entry("2000-01-31T12:30:00Z"), db)).rejects.toMatchObject({ code: "STATE" });

    // Even raw SQL cannot move the boundary back or clear it.
    await expect(db.company.update({ where: { id: 1 }, data: { booksClosedThrough: new Date("1999-12-31") } })).rejects.toThrow(/reopened/i);
    await expect(db.company.update({ where: { id: 1 }, data: { booksClosedThrough: null } })).rejects.toThrow(/reopened/i);

    const ev = await db.auditEvent.findFirst({ where: { action: "company.books_closed", userId: admin.id } });
    expect(ev).not.toBeNull();
  });

  it("the database itself refuses a back-dated insert and a back-dated posting (trigger backstop)", async () => {
    const pendingInRange = await db.journalEntry.findFirst({ where: { date: { lte: new Date("2000-01-31") } } });
    expect(pendingInRange).not.toBeNull(); // from the previous test
    await expect(
      db.journalEntry.create({ data: { txId: uniq("TX-X-"), idempotencyKey: uniq("raw-"), date: new Date("2000-01-10"), description: "raw insert", createdById: admin.id } }),
    ).rejects.toThrow(/closed/i);
    // Boundary day with a time of day is blocked by the trigger too.
    await expect(
      db.journalEntry.create({ data: { txId: uniq("TX-Y-"), idempotencyKey: uniq("raw-"), date: new Date("2000-01-31T23:59:00Z"), description: "raw insert late", createdById: admin.id } }),
    ).rejects.toThrow(/closed/i);
  });
});
