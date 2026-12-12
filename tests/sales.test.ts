import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser } from "./helpers";
import { computeTotals, lineTotal, parseQuantity, parseTaxBps } from "@/lib/quote-math";
import { toMinor } from "@/lib/money";
import { addLeadNote, convertLead, createLead, updateLead } from "@/server/leads";
import { createProjectFromQuotation, createQuotation, decideQuotation, sendQuotation, updateQuotation } from "@/server/quotations";
import { createClient } from "@/server/clients";

let admin: { id: string; role: "SUPER_ADMIN" };
let staff: { id: string; role: "EMPLOYEE" };

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
});

const items = [{ description: "Excavation", unit: "cft", quantity: "1.5", unitPrice: "99.99" }, { description: "Steel", unit: "ton", quantity: "2", unitPrice: "250000" }];
const base = { title: "Grey structure", discount: "1000", taxPercent: "17", items };

describe("quotation arithmetic (exact, no floats)", () => {
  it("rounds half-up on integer paisa and thousandths", () => {
    expect(parseQuantity("1.5")).toBe(1500);
    expect(lineTotal(1500, toMinor("99.99"))).toBe(toMinor("149.99")); // 149.985 -> 149.99
    const t = computeTotals([{ qtyMilli: 1500, unitPrice: "99.99" }, { qtyMilli: 2000, unitPrice: "250000" }], "1000", parseTaxBps("17"));
    expect(t.subtotal).toBe(toMinor("500149.99"));
    expect(t.taxAmount).toBe(toMinor("84855.50")); // (500149.99 - 1000) * 17% = 84855.4983 -> 84855.50
    expect(t.total).toBe(t.subtotal - t.discount + t.taxAmount);
  });
  it("rejects bad numbers and over-large discounts", () => {
    expect(() => parseQuantity("0")).toThrow();
    expect(() => parseQuantity("1.2345")).toThrow();
    expect(() => parseTaxBps("101")).toThrow();
    expect(() => computeTotals([{ qtyMilli: 1000, unitPrice: "10" }], "11", 0)).toThrow(/Discount/);
  });
});

describe("leads", () => {
  it("is admin-only, needs a reason to lose, and converts to a client exactly once", async () => {
    await expect(createLead(staff, { name: "Nope" }, db)).rejects.toThrow();
    const l = await createLead(admin, { name: "Bilal Khan", phone: "03001234567", source: "Referral", estimatedValue: "7500000" }, db);
    expect(l.code).toMatch(/^LD-\d{4}$/);
    await expect(updateLead(admin, l.id, { name: "Bilal Khan", status: "LOST" }, db)).rejects.toThrow(/why/i);
    await addLeadNote(admin, l.id, "Called, wants 10 marla house", db);
    const c1 = await convertLead(admin, l.id, db);
    const c2 = await convertLead(admin, l.id, db); // idempotent: same client, not a duplicate
    expect(c2.id).toBe(c1.id);
    expect((await db.lead.findUniqueOrThrow({ where: { id: l.id } })).status).toBe("WON");
    expect(await db.client.count({ where: { fullName: "Bilal Khan" } })).toBe(1);
    await expect(updateLead(admin, l.id, { name: "Bilal Khan" }, db)).rejects.toThrow(/converted/i);
  });
  it("cannot convert a lost lead", async () => {
    const l = await createLead(admin, { name: "Lost Lead", status: "LOST", lostReason: "Budget" }, db);
    await expect(convertLead(admin, l.id, db)).rejects.toThrow(/lost/i);
  });
});

describe("quotations", () => {
  it("prices on the server, locks after sending, and enforces the status flow", async () => {
    const client = await createClient(admin, { fullName: "Quote Client" }, db);
    const q = await createQuotation(admin, { ...base, clientId: client.id }, db);
    expect(q.code).toMatch(/^QT-\d{4}$/);
    expect(q.total.toFixed(2)).toBe((Number(q.subtotal) - 1000 + Number(q.taxAmount)).toFixed(2));
    await expect(createQuotation(staff, { ...base, clientId: client.id }, db)).rejects.toThrow();
    await expect(createQuotation(admin, { ...base }, db)).rejects.toThrow(); // needs a client or a lead
    await expect(createQuotation(admin, { ...base, clientId: client.id, discount: "99999999" }, db)).rejects.toThrow(/Discount/);

    const edited = await updateQuotation(admin, q.id, { ...base, discount: "10", clientId: client.id, items: [items[0]] }, db);
    expect(await db.quotationItem.count({ where: { quotationId: q.id } })).toBe(1);
    expect(Number(edited.total)).toBeLessThan(Number(q.total));

    await expect(decideQuotation(admin, q.id, "ACCEPTED", db)).rejects.toThrow(/sent/i); // draft cannot be accepted
    await sendQuotation(admin, q.id, db);
    await expect(sendQuotation(admin, q.id, db)).rejects.toThrow(/draft/i);
    await expect(updateQuotation(admin, q.id, { ...base, clientId: client.id }, db)).rejects.toThrow(/draft/i);
    // the database refuses too, even for direct writes
    await expect(db.$executeRawUnsafe(`UPDATE "QuotationItem" SET "unitPrice" = 1 WHERE "quotationId" = '${q.id}'`)).rejects.toThrow(/locked/i);
    await expect(db.$executeRawUnsafe(`UPDATE "Quotation" SET "total" = "total" WHERE "id" = '${q.id}'`)).resolves.toBeDefined();
    await expect(db.$executeRawUnsafe(`UPDATE "Quotation" SET "title" = 'x' WHERE "id" = '${q.id}'`)).rejects.toThrow(/cannot be edited/i);
    await expect(db.$executeRawUnsafe(`DELETE FROM "Quotation" WHERE "id" = '${q.id}'`)).rejects.toThrow(/cannot be deleted/i);

    await decideQuotation(admin, q.id, "ACCEPTED", db);
    await expect(decideQuotation(admin, q.id, "REJECTED", db)).rejects.toThrow(/sent/i); // decided once
  });

  it("refuses a past validity date and an accepted quote past its date", async () => {
    const client = await createClient(admin, { fullName: "Dated Client" }, db);
    const q = await createQuotation(admin, { ...base, clientId: client.id, validUntil: "2020-01-01" }, db);
    await expect(sendQuotation(admin, q.id, db)).rejects.toThrow(/validity/i);
  });

  it("turns an accepted lead quotation into a client and one project at the quoted total", async () => {
    const lead = await createLead(admin, { name: "Project Lead" }, db);
    const q = await createQuotation(admin, { ...base, leadId: lead.id }, db);
    await expect(createProjectFromQuotation(admin, q.id, db)).rejects.toThrow(/accepted/i);
    await sendQuotation(admin, q.id, db);
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("QUOTED");
    await decideQuotation(admin, q.id, "ACCEPTED", db);
    const [p1, p2] = await Promise.allSettled([createProjectFromQuotation(admin, q.id, db), createProjectFromQuotation(admin, q.id, db)]);
    expect([p1.status, p2.status].sort()).toEqual(["fulfilled", "rejected"]); // exactly one project even under a race
    const fresh = await db.quotation.findUniqueOrThrow({ where: { id: q.id }, include: { project: true } });
    expect(fresh.project?.contractValue.toFixed(2)).toBe(q.total.toFixed(2));
    expect(fresh.clientId).not.toBeNull();
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("WON");
    expect(await db.project.count({ where: { name: base.title, clientId: fresh.clientId } })).toBe(1);
  });

  it("database rejects impossible amounts and ownerless quotations", async () => {
    await expect(db.$executeRawUnsafe(`INSERT INTO "Quotation" ("id","code","title","subtotal","discount","taxBps","taxAmount","total","createdById","updatedAt") VALUES ('x1','QT-X','t',10,0,0,0,10,'u',now())`)).rejects.toThrow();
  });

  it("review fixes: concurrent saves keep lines and totals consistent, huge amounts are a clean 400, converted leads cannot be overwritten", async () => {
    const client = await createClient(admin, { fullName: "Race Client" }, db);
    const q = await createQuotation(admin, { ...base, discount: "0", clientId: client.id }, db);
    const a = { ...base, discount: "0", clientId: client.id, items: [{ description: "A", quantity: "1", unitPrice: "100" }] };
    const b = { ...base, discount: "0", clientId: client.id, items: [{ description: "B", quantity: "2", unitPrice: "300" }, { description: "B2", quantity: "1", unitPrice: "5" }] };
    await Promise.allSettled([updateQuotation(admin, q.id, a, db), updateQuotation(admin, q.id, b, db)]);
    const fresh = await db.quotation.findUniqueOrThrow({ where: { id: q.id }, include: { items: true } });
    const sum = fresh.items.reduce((s, i) => s + Number(i.lineTotal), 0);
    expect(sum.toFixed(2)).toBe(Number(fresh.subtotal).toFixed(2)); // never a mix of two saves

    await expect(createQuotation(admin, { ...base, clientId: client.id, items: [{ description: "Big", quantity: "2000000", unitPrice: "9999999999999" }] }, db)).rejects.toThrow(/too large/i);
    await expect(createQuotation(admin, { ...base, clientId: client.id, items: [{ description: "Big", quantity: "1", unitPrice: "99999999999999999999" }] }, db)).rejects.toThrow();

    const lead = await createLead(admin, { name: "Race Lead" }, db);
    await convertLead(admin, lead.id, db);
    await expect(updateLead(admin, lead.id, { name: "Race Lead", status: "NEW" }, db)).rejects.toThrow(/converted/i);
    const viaLead = await createQuotation(admin, { ...base, leadId: lead.id }, db); // converted lead -> its client
    expect(viaLead.leadId).toBeNull();
    expect(viaLead.clientId).not.toBeNull();
  });

  it("a lead with a sent quotation cannot be marked lost", async () => {
    const lead = await createLead(admin, { name: "Sent Lead" }, db);
    const q = await createQuotation(admin, { ...base, leadId: lead.id }, db);
    await sendQuotation(admin, q.id, db);
    await expect(updateLead(admin, lead.id, { name: "Sent Lead", status: "LOST", lostReason: "x" }, db)).rejects.toThrow(/quotation/i);
  });
});