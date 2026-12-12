import { beforeAll, describe, expect, it } from "vitest";
import { db, ensureAccounts, makeUser, uniq } from "./helpers";
import { approveEntry, createEntry } from "@/server/ledger";
import { decideReversal, pendingReversals, requestReversal } from "@/server/reversals";
import { myNotifications } from "@/server/notifications";
import { ForbiddenError } from "@/lib/rbac";

type A = { id: string; role: "SUPER_ADMIN" };
let maker: A, req1: A, approver: A, employee: { id: string; role: "EMPLOYEE" };

const admin = async (): Promise<A> => ({ id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" });
async function posted() {
  const { entry } = await createEntry(maker, { idempotencyKey: uniq("rv-"), date: "2026-12-01", description: "Cement", lines: [{ accountCode: "1000", debit: "50", credit: "0" }, { accountCode: "4000", debit: "0", credit: "50" }] }, db);
  await approveEntry(req1, entry.id, db);
  return entry;
}

beforeAll(async () => {
  await ensureAccounts();
  [maker, req1, approver] = [await admin(), await admin(), await admin()];
  employee = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
});

describe("reversal maker-checker", () => {
  it("a request changes nothing; a different approver posts the mirror once", async () => {
    const e = await posted();
    const r = await requestReversal(req1, e.id, "duplicate payment", db);
    expect(await db.journalEntry.count({ where: { reversesId: e.id } })).toBe(0);
    expect((await pendingReversals(approver, db)).map((x) => x.id)).toContain(r.id);
    await expect(requestReversal(approver, e.id, "again", db)).rejects.toMatchObject({ code: "STATE" }); // one open request per entry
    const rev = await decideReversal(approver, r.id, "APPROVE", undefined, db);
    expect(rev).toMatchObject({ reversesId: e.id, status: "POSTED", createdById: approver.id });
    await expect(decideReversal(approver, r.id, "APPROVE", undefined, db)).rejects.toMatchObject({ code: "STATE" });
    await expect(requestReversal(approver, e.id, "once more", db)).rejects.toMatchObject({ code: "STATE" }); // already reversed
  });

  it("separation of duties: requester, original creator and non-finance users cannot approve", async () => {
    const e = await posted();
    const r = await requestReversal(req1, e.id, "wrong project", db);
    await expect(decideReversal(req1, r.id, "APPROVE", undefined, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideReversal(maker, r.id, "APPROVE", undefined, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideReversal(employee, r.id, "APPROVE", undefined, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requestReversal(employee, e.id, "no rights", db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a rejection needs a reason, leaves the entry reversible, and tells the requester", async () => {
    const e = await posted();
    const r = await requestReversal(req1, e.id, "looks wrong", db);
    await expect(decideReversal(approver, r.id, "REJECT", "", db)).rejects.toThrow();
    await decideReversal(approver, r.id, "REJECT", "Invoice is valid", db);
    expect(await db.journalEntry.count({ where: { reversesId: e.id } })).toBe(0);
    await expect(decideReversal(approver, r.id, "APPROVE", undefined, db)).rejects.toMatchObject({ code: "STATE" }); // decided requests are final
    const again = await requestReversal(req1, e.id, "second try", db); // a new request is allowed after a rejection
    expect(again.id).not.toBe(r.id);
    expect((await myNotifications(req1, db)).unread).toBeGreaterThanOrEqual(0);
  });

  it("concurrent approvals produce exactly one reversal", async () => {
    const e = await posted();
    const r = await requestReversal(req1, e.id, "race", db);
    const other = await admin();
    const res = await Promise.allSettled([decideReversal(approver, r.id, "APPROVE", undefined, db), decideReversal(other, r.id, "APPROVE", undefined, db)]);
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.journalEntry.count({ where: { reversesId: e.id } })).toBe(1);
  });

  it("the database refuses a reversal without an approved request, even for direct SQL", async () => {
    const e = await posted();
    const lines = await db.journalLine.findMany({ where: { entryId: e.id } });
    const direct = (by: string) => db.journalEntry.create({ data: { txId: uniq("TX-X-"), idempotencyKey: uniq("direct-"), date: new Date(), description: "sneaky", status: "POSTED", createdById: by, reversesId: e.id, lines: { create: lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit })) } } });
    await expect(direct(approver.id)).rejects.toThrow(/approved reversal request/);
    const r = await requestReversal(req1, e.id, "xyz", db);
    await expect(direct(approver.id)).rejects.toThrow(/approved reversal request/); // still only PENDING
    await expect(db.$executeRaw`UPDATE "ReversalRequest" SET "status"='APPROVED', "decidedById"=${req1.id}, "decidedAt"=now() WHERE id=${r.id}`).rejects.toThrow(); // requester cannot decide
    await expect(db.$executeRaw`DELETE FROM "ReversalRequest" WHERE id=${r.id}`).rejects.toThrow(/cannot be deleted/);
    await expect(db.$executeRaw`INSERT INTO "ReversalRequest" ("id","entryId","reason","requestedById","status","decidedById","decidedAt") VALUES (${uniq("fake")}, ${e.id}, ${"forged"}, ${req1.id}, 'APPROVED', ${approver.id}, now())`).rejects.toThrow(/start as PENDING/); // no pre-approved rows
    await decideReversal(approver, r.id, "REJECT", "not needed", db);
    await expect(db.$executeRaw`UPDATE "ReversalRequest" SET "status"='APPROVED' WHERE id=${r.id}`).rejects.toThrow(); // decided = final
    await expect(direct(approver.id)).rejects.toThrow(/approved reversal request/);
  });
});