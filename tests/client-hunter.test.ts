import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createLead } from "@/server/leads";
import { importProspects, previewProspects } from "@/server/client-hunter";
import { parseDelimited, phoneKey, prospectScore, prospectScoreWhy, readProspects } from "@/lib/prospects";

let admin: { id: string; role: "SUPER_ADMIN" };
let staff: { id: string; role: "EMPLOYEE" };
let tag: string;

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
  tag = String(Math.floor(Math.random() * 9e6) + 1e6);
});

describe("prospect parsing helpers", () => {
  it("handles quotes, embedded commas/newlines, BOM, tabs and semicolons", () => {
    expect(parseDelimited('\uFEFFname,note\n"Khan, A","line1\nline2"\n')).toEqual([["name", "note"], ["Khan, A", "line1\nline2"]]);
    expect(parseDelimited("name\tcity\nAli\tLahore")[1]).toEqual(["Ali", "Lahore"]);
    expect(parseDelimited("name;city\nAli;Lahore")[1]).toEqual(["Ali", "Lahore"]);
  });
  it("maps header aliases, ignores unknown columns, requires a name column", () => {
    const r = readProspects("Full Name,Mobile,Budget,Colour\nAli,0300 1,1,000,000,red");
    expect(r.error).toBeUndefined();
    expect(r.rows[0]).toMatchObject({ name: "Ali", phone: "0300 1" });
    expect(r.ignoredColumns).toEqual(["Colour"]);
    expect(readProspects("city,phone\nA,1").error).toMatch(/name/);
  });
  it("normalises phone formats to one key and scores completeness", () => {
    const keys = ["0300-1234567", "+92 300 1234567", "00923001234567", "(0300) 123 4567"].map(phoneKey);
    expect(new Set(keys).size).toBe(1);
    expect(phoneKey("123")).toBeNull();
    expect(prospectScore({})).toBe(0);
    expect(prospectScore({ phone: "03001234567", email: "a@b.pk", company: "X", city: "L", interest: "i", estimatedValue: "1" })).toBe(100);
  });
});

describe("client hunter preview and import", () => {
  it("matches stored numbers written with dashes/country code, and two simultaneous imports create the list once", async () => {
    await createLead(admin, { name: "Dashed Person", phone: `+92-320-${tag}` }, db);
    const p = await previewProspects(admin, { csv: `name,phone\nSomeone Else,0320${tag}` }, db);
    expect(p.rows[0]!.state).toBe("DUPLICATE_EXISTING");
    const csv = `name,phone\nRace A,0340${tag}\nRace B,0341${tag}`;
    const [a, b] = await Promise.all([importProspects(admin, { csv }, db), importProspects(admin, { csv }, db)]);
    expect(a.created + b.created).toBe(2);
  });

  it("flags existing, in-file duplicates and invalid rows; writes nothing on preview", async () => {
    await createLead(admin, { name: "Existing Person", company: "Old Co", phone: `0301${tag}`, email: `old${tag}@example.com` }, db);
    const before = await db.lead.count();
    const csv = [
      "name,company,phone,email,city",
      `Phone Dup,X,+92 301 ${tag},,Lahore`,
      `Email Dup,Y,,OLD${tag}@Example.com,`,
      `Existing Person,Old Co,,,`,
      `Fresh One,Z,0302${tag},fresh${tag}@example.com,Multan`,
      `Fresh Again,Z,0302-${tag},,`,
      `X,,,,`,
      `Bad Mail,Q,,not-an-email,`,
    ].join("\n");
    const p = await previewProspects(admin, { csv }, db);
    expect(p.rows.map((r) => r.state)).toEqual(["DUPLICATE_EXISTING", "DUPLICATE_EXISTING", "DUPLICATE_EXISTING", "NEW", "DUPLICATE_IN_FILE", "INVALID", "INVALID"]);
    expect(p.counts).toEqual({ new: 1, duplicateExisting: 3, duplicateInFile: 1, invalid: 2 });
    expect(await db.lead.count()).toBe(before);
  });

  it("imports only new rows as leads with the source set, audits once, and is idempotent", async () => {
    const csv = `name,company,phone,city,value\nImport A,Co ${tag},0310${tag},Karachi,"1,500,000"\nImport B,Co2 ${tag},0311${tag},,\n`;
    const r = await importProspects(admin, { csv }, db);
    expect(r.created).toBe(2);
    const leads = await db.lead.findMany({ where: { code: { in: r.codes } }, orderBy: { code: "asc" } });
    expect(leads.every((l) => l.source === "Client Hunter import" && l.status === "NEW" && l.createdById === admin.id)).toBe(true);
    expect(leads[0]!.estimatedValue?.toString()).toBe("1500000");
    const ev = await db.auditEvent.findFirst({ where: { action: "leads.imported", userId: admin.id }, orderBy: { at: "desc" } });
    expect(ev?.metadata).toMatchObject({ created: 2 });
    const again = await importProspects(admin, { csv }, db);
    expect(again.created).toBe(0);
    expect(again.preview.counts.duplicateExisting).toBe(2);
  });

  it("enforces size limits and permissions", async () => {
    await expect(previewProspects(staff, { csv: "name\nA B" }, db)).rejects.toThrow();
    await expect(importProspects(staff, { csv: "name\nA B" }, db)).rejects.toThrow();
    await expect(previewProspects(admin, { csv: "" }, db)).rejects.toThrow();
    const many = "name\n" + Array.from({ length: 301 }, (_, i) => `Person ${i}`).join("\n");
    await expect(previewProspects(admin, { csv: many }, db)).rejects.toThrow(/at most 300/);
    await expect(previewProspects(admin, { csv: "city\nx" }, db)).rejects.toThrow(/name/);
  });
});
it("explains every score with the details that earned it", () => {
  expect(prospectScoreWhy({})).toMatch(/^no usable/);
  expect(prospectScoreWhy({ phone: "0300-1234567", email: "a@b.pk" })).toBe("phone +30, email +20");
  expect(prospectScoreWhy({ phone: "123", email: "not-an-email" })).toMatch(/^no usable/); // unusable values earn nothing
  const all = { phone: "0300-1234567", email: "a@b.pk", company: "X", city: "Lahore", interest: "plaza", estimatedValue: "100" };
  expect(prospectScore(all)).toBe(100);
  expect(prospectScoreWhy(all)).toBe("phone +30, email +20, company +15, city +10, interest +15, value +10");
});

it("refuses a list with an unclosed quote instead of merging rows into one prospect", () => {
  const r = readProspects('name,company\n"Bad Quote,Co\nGood Person,Co2');
  expect(r.rows).toHaveLength(0);
  expect(r.error).toMatch(/never closed/);
  expect(readProspects('name,company\n"Ok, Quoted",Co').rows[0]?.name).toBe("Ok, Quoted");
});
