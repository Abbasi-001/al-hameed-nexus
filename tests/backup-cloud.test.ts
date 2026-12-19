import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, makeUser } from "./helpers";

// An in-memory stand-in for the private Vercel Blob store: nothing leaves this machine.
const store = new Map<string, { bytes: Buffer; uploadedAt: Date }>();
vi.mock("@vercel/blob", () => ({
  put: async (pathname: string, body: Buffer) => { if (store.has(pathname)) throw new Error("exists"); store.set(pathname, { bytes: Buffer.from(body), uploadedAt: new Date() }); return { pathname }; },
  get: async (pathname: string) => { const b = store.get(pathname); return b ? { statusCode: 200, stream: new Blob([new Uint8Array(b.bytes)]).stream() } : null; },
  del: async (p: string | string[]) => { for (const x of Array.isArray(p) ? p : [p]) store.delete(x); },
  list: async ({ prefix = "" }: { prefix?: string }) => ({ blobs: [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([pathname, v]) => ({ pathname, size: v.bytes.length, uploadedAt: v.uploadedAt })), hasMore: false }),
}));

const { checkBackup, cloudBackups, listBackups, readBackup, runBackup } = await import("@/server/backup-admin");

let admin: { id: string; role: "SUPER_ADMIN" };
beforeAll(async () => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-token-not-real");
  vi.stubEnv("NEXUS_BACKUP_KEEP", "2");
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
  store.set("avatars/one.png", { bytes: Buffer.from("png-bytes"), uploadedAt: new Date() });
});
afterAll(() => vi.unstubAllEnvs());

describe("backups on Vercel (private cloud storage)", () => {
  it("creates an encrypted backup in backups/, lists it, downloads it and verifies it, including stored files", async () => {
    expect(cloudBackups()).toBe(true);
    const r = await runBackup(admin, db);
    expect(store.has(`backups/${r.name}`)).toBe(true);
    const listed = await listBackups(admin);
    expect(listed.map((b) => b.name)).toContain(r.name);
    const bytes = await readBackup(r.name);
    expect(bytes.subarray(0, 4).toString()).not.toContain("{"); // encrypted, not plain JSON
    const v = await checkBackup(admin, r.name, db);
    expect(v.ok).toBe(true);
    expect(v.files).toBe(1); // the stored picture went into the backup
    expect(await db.auditEvent.count({ where: { action: "backup.created", entityId: r.name } })).toBe(1);
  });

  it("keeps only the newest N backups and refuses made-up names", async () => {
    for (let i = 0; i < 2; i++) { await new Promise((res) => setTimeout(res, 1100)); await runBackup(admin, db); }
    expect((await listBackups(admin)).length).toBe(2);
    await expect(readBackup("../secret.txt")).rejects.toThrow(/Invalid/);
    await expect(readBackup("nexus-backup-20200101-000000.nxb")).rejects.toThrow(/not found/);
  });

  it("only administrators may use backups", async () => {
    const e = await makeUser("EMPLOYEE");
    await expect(listBackups({ id: e.id, role: "EMPLOYEE" })).rejects.toThrow();
    await expect(runBackup({ id: e.id, role: "EMPLOYEE" }, db)).rejects.toThrow();
  });
});
