import { beforeAll, describe, expect, it, vi } from "vitest";
import { db, makeUser } from "./helpers";
import { decideVerification, myVerification, pendingVerifications, requestVerification } from "@/server/verification";
import { VERIFIED_PRICE_PKR, whatsappLink, whatsappNumber } from "@/lib/verified";
import { ForbiddenError } from "@/lib/rbac";

let admin: { id: string; role: "SUPER_ADMIN" };
let admin2: { id: string; role: "SUPER_ADMIN" };
beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  admin2 = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});
const emp = async () => { const u = await makeUser("EMPLOYEE"); return { id: u.id, role: "EMPLOYEE" as const }; };

describe("blue verified tick", () => {
  it("costs Rs 1,000 and the WhatsApp number comes from the environment (never hard-coded)", () => {
    expect(VERIFIED_PRICE_PKR).toBe(1000);
    vi.stubEnv("NEXUS_WHATSAPP", "03000000000");
    expect(whatsappNumber()).toBe("923000000000");
    expect(whatsappLink("Ali", "ali")).toContain("https://wa.me/923000000000?text=");
    vi.stubEnv("NEXUS_WHATSAPP", "");
    expect(whatsappNumber()).toBeNull();
    expect(whatsappLink("Ali", "ali")).toBeNull();
    vi.unstubAllEnvs();
  });

  it("a request is saved once (a second press changes nothing) and the administrators are told", async () => {
    const e = await emp();
    const a = await requestVerification(e, db);
    const b = await requestVerification(e, db);
    expect(b.request.id).toBe(a.request.id);
    expect(await db.verificationRequest.count({ where: { userId: e.id, status: "PENDING" } })).toBe(1);
    expect((await myVerification(e, db)).pending).toBe(true);
    expect(await db.notification.count({ where: { kind: "verification.request", audience: "SUPER_ADMIN" } })).toBeGreaterThan(0);
    expect((await pendingVerifications(admin, db)).some((r) => r.id === a.request.id)).toBe(true);
  });

  it("only an administrator decides; approving sets the tick and tells the person; it is audited", async () => {
    const e = await emp();
    const r = (await requestVerification(e, db)).request;
    await expect(decideVerification(e, r.id, { decision: "APPROVE" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await decideVerification(admin, r.id, { decision: "APPROVE" }, db);
    expect((await db.user.findUniqueOrThrow({ where: { id: e.id } })).verifiedAt).not.toBeNull();
    expect((await myVerification(e, db)).verified).toBe(true);
    expect(await db.notification.count({ where: { userId: e.id, kind: "verification.decision" } })).toBe(1);
    expect(await db.auditEvent.count({ where: { userId: admin.id, entityId: r.id } })).toBeGreaterThan(0);
  });

  it("a request is decided only once, and rejecting leaves no tick (the person may ask again)", async () => {
    const e = await emp();
    const r = (await requestVerification(e, db)).request;
    await decideVerification(admin2, r.id, { decision: "REJECT" }, db);
    await expect(decideVerification(admin, r.id, { decision: "APPROVE" }, db)).rejects.toThrow();
    expect((await db.user.findUniqueOrThrow({ where: { id: e.id } })).verifiedAt).toBeNull();
    const again = await requestVerification(e, db);
    expect(again.request.id).not.toBe(r.id);
  });

  it("someone who already has the tick cannot ask again, and the Super Admin cannot buy one", async () => {
    const e = await emp();
    const r = (await requestVerification(e, db)).request;
    await decideVerification(admin, r.id, { decision: "APPROVE" }, db);
    await expect(requestVerification(e, db)).rejects.toThrow(/already have/);
    await expect(requestVerification(admin, db)).rejects.toThrow();
  });
});
