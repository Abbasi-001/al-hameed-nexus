import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser } from "./helpers";
import { createMaterial, getMaterial, listMaterials, recordMovement, updateMaterial } from "@/server/inventory";
import { createProject } from "@/server/projects";

let admin: { id: string; role: "SUPER_ADMIN" };
let staff: { id: string; role: "EMPLOYEE" };

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  staff = { id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" };
});

const mat = (name: string, extra: Record<string, unknown> = {}) => createMaterial(admin, { name, unit: "bag", reorderLevel: "10", ...extra }, db);
const onHand = async (id: string) => (await getMaterial(admin, id, db))!.onHandMilli;

describe("inventory", () => {
  it("is admin-only", async () => {
    await expect(createMaterial(staff, { name: "Cement", unit: "bag" }, db)).rejects.toThrow();
    const m = await mat("Cement guard");
    await expect(recordMovement(staff, { materialId: m.id, kind: "RECEIVE", quantity: "5" }, db)).rejects.toThrow();
    await expect(listMaterials(staff, {}, db)).rejects.toThrow();
  });

  it("tracks stock exactly (3 decimals) and flags low stock", async () => {
    const m = await mat("Sand");
    expect(m.code).toMatch(/^MT-\d{4}$/);
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "100.5", unitCost: "1250.50", note: "Challan 41" }, db);
    await recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "90.25", note: "to site" }, db);
    expect(await onHand(m.id)).toBe(10250); // 10.250
    expect((await getMaterial(admin, m.id, db))!.low).toBe(false);
    await recordMovement(admin, { materialId: m.id, kind: "ADJUST_DOWN", quantity: "0.5", note: "damaged" }, db);
    expect((await listMaterials(admin, { low: true }, db)).map((r) => r.id)).toContain(m.id); // 9.750 <= 10
  });

  it("never lets stock go negative, even for two simultaneous issues", async () => {
    const m = await mat("Steel");
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "10" }, db);
    await expect(recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "10.001", note: "x" }, db)).rejects.toThrow(/Not enough stock/i);
    const r = await Promise.allSettled([1, 2].map((n) => recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "6", note: `race ${n}` }, db)));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const lost = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ name: "InventoryError" }); // a clean 400-class error, not a raw database error
    expect(await onHand(m.id)).toBe(4000);
  });

  it("validates input: reasons, quantities, costs", async () => {
    const m = await mat("Bricks");
    await expect(recordMovement(admin, { materialId: m.id, kind: "ADJUST_UP", quantity: "1" }, db)).rejects.toThrow(/why/i);
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "0" }, db)).rejects.toThrow();
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "1.2345" }, db)).rejects.toThrow();
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "-5" }, db)).rejects.toThrow();
    await expect(recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "1" }, db)).rejects.toThrow(/project|where/i);
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "1", unitCost: "-3" }, db)).rejects.toThrow();
    await expect(recordMovement(admin, { materialId: "nope", kind: "RECEIVE", quantity: "1" }, db)).rejects.toThrow(/not found/i);
  });

  it("records a retried request once", async () => {
    const m = await mat("Gravel");
    const body = { materialId: m.id, kind: "RECEIVE", quantity: "7", requestId: "req-abc-12345" };
    const [a, b] = await Promise.all([recordMovement(admin, body, db), recordMovement(admin, body, db)]);
    expect(a.id).toBe(b.id);
    expect(await onHand(m.id)).toBe(7000);
  });

  it("issues to a project and shows it in the history", async () => {
    const p = await createProject(admin, { name: "Stock Project" }, db);
    const m = await mat("Paint");
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "20" }, db);
    await recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "5", projectId: p.id }, db);
    expect((await getMaterial(admin, m.id, db))!.movements.some((v) => v.projectId === p.id && v.delta === -5000)).toBe(true);
    await expect(recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "1", projectId: "missing" }, db)).rejects.toThrow(/not found/i);
  });

  it("locks the unit once stock has moved, and inactive materials take no movements", async () => {
    const m = await mat("Pipes");
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "3" }, db);
    await expect(updateMaterial(admin, m.id, { name: "Pipes", unit: "meter" }, db)).rejects.toThrow(/unit/i);
    await updateMaterial(admin, m.id, { name: "Pipes", unit: "bag", active: "false" }, db);
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "1" }, db)).rejects.toThrow(/inactive/i);
    expect((await listMaterials(admin, {}, db)).some((r) => r.id === m.id)).toBe(false);
  });

  it("the database keeps the stock ledger append-only and consistent", async () => {
    const m = await mat("Tiles");
    const mv = await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "2" }, db);
    await expect(db.$executeRawUnsafe(`UPDATE "StockMovement" SET "delta" = 99000 WHERE "id" = '${mv.id}'`)).rejects.toThrow(/not allowed/i);
    await expect(db.$executeRawUnsafe(`DELETE FROM "StockMovement" WHERE "id" = '${mv.id}'`)).rejects.toThrow(/not allowed/i);
    await expect(db.$executeRawUnsafe(`INSERT INTO "StockMovement" ("id","materialId","kind","delta","createdById") VALUES ('bad1','${m.id}','ISSUE',500,'u')`)).rejects.toThrow(); // ISSUE must be negative
    await expect(db.$executeRawUnsafe(`INSERT INTO "StockMovement" ("id","materialId","kind","delta","createdById") VALUES ('bad2','${m.id}','ISSUE',-999000,'u')`)).rejects.toThrow(/Not enough stock/);
  });

  it("review fixes: reused request id with different content is refused, project rules, size cap, unit frozen by the database", async () => {
    const m = await mat("Review Cement");
    const other = await mat("Review Other");
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "5", requestId: "reuse-key-0001" }, db);
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "9", requestId: "reuse-key-0001" }, db)).rejects.toThrow(/different movement/i);
    await expect(recordMovement(admin, { materialId: other.id, kind: "RECEIVE", quantity: "5", requestId: "reuse-key-0001" }, db)).rejects.toThrow(/different movement/i);
    const done = await createProject(admin, { name: "Finished", status: "COMPLETED" }, db);
    await expect(recordMovement(admin, { materialId: m.id, kind: "ISSUE", quantity: "1", projectId: done.id }, db)).rejects.toThrow(/completed|cancelled/i);
    const live = await createProject(admin, { name: "Live" }, db);
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "1", projectId: live.id }, db)).rejects.toThrow(/only be chosen when issuing/i);
    await recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "1999990" }, db); // 1,999,995 in stock: below the cap
    await expect(recordMovement(admin, { materialId: m.id, kind: "RECEIVE", quantity: "100" }, db)).rejects.toThrow();
    await expect(db.$executeRawUnsafe(`UPDATE "Material" SET "unit" = 'ton' WHERE "id" = '${m.id}'`)).rejects.toThrow(/unit of a material/i);
  });
});