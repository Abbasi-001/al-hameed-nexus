import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser } from "./helpers";
import {
  addProvider, aiComplete, assertSafeBaseUrl, deleteProvider, listProviders, rotateKey, scrubSecret, setDefaultProvider, testProvider, updateProvider,
} from "@/server/ai-providers";
import { ForbiddenError } from "@/lib/rbac";

const KEY = "AIzaSyTESTKEY1234567890abcdefXYZ";
let admin: { id: string; role: "SUPER_ADMIN" };
const emp = { id: "e1", role: "EMPLOYEE" as const };

type Seen = { url: string; headers: Record<string, string>; body: string };
function fakeFetch(respond: (s: Seen) => Response | Promise<Response>, seen: Seen[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const s = { url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? "") };
    seen.push(s);
    return respond(s);
  }) as typeof fetch;
}
const geminiOk = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }), { status: 200 });

beforeAll(async () => {
  admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" };
});

describe("key storage", () => {
  it("stores only ciphertext and never returns the key", async () => {
    const p = await addProvider(admin, { kind: "GEMINI", label: "Gem A", model: "gemini-2.0-flash", apiKey: KEY });
    expect(JSON.stringify(p)).not.toContain(KEY);
    const row = await db.aiProvider.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.encryptedKey.startsWith("v1.")).toBe(true);
    expect(row.encryptedKey).not.toContain(KEY);
    expect(row.keyHint).toMatch(/^AIza\*{12}/);
    expect(row.keyHint).not.toContain("SyTEST");
    const list = await listProviders(admin);
    expect(JSON.stringify(list)).not.toContain(KEY);
    expect(JSON.stringify(list)).not.toContain("v1.");
    expect(p.isDefault).toBe(true); // first provider becomes the default
  });

  it("the database itself refuses a plaintext key", async () => {
    await expect(
      db.aiProvider.create({ data: { kind: "OPENAI", label: "bad", model: "m", encryptedKey: "sk-plaintext-key", keyHint: "x", createdById: admin.id } }),
    ).rejects.toThrow();
  });

  it("only one default at a time", async () => {
    const a = (await listProviders(admin))[0]!;
    const b = await addProvider(admin, { kind: "OPENAI", label: "Oai", model: "gpt-4o-mini", apiKey: "sk-test-abcdefgh12345678" });
    expect(b.isDefault).toBe(false);
    await setDefaultProvider(admin, b.id);
    const after = await listProviders(admin);
    expect(after.filter((x) => x.isDefault).map((x) => x.id)).toEqual([b.id]);
    await setDefaultProvider(admin, a.id);
  });

  it("is admin-only and audited", async () => {
    await expect(listProviders(emp)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addProvider(emp, { kind: "GEMINI", label: "x1", model: "m", apiKey: KEY })).rejects.toBeInstanceOf(ForbiddenError);
    const ev = await db.auditEvent.findMany({ where: { action: "ai.provider_added" } });
    expect(ev.length).toBeGreaterThan(0);
    expect(JSON.stringify(ev, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain(KEY);
  });

  it("rotating a key replaces the ciphertext and resets the test status", async () => {
    const p = (await listProviders(admin))[0]!;
    const before = (await db.aiProvider.findUniqueOrThrow({ where: { id: p.id } })).encryptedKey;
    await rotateKey(admin, p.id, "AIzaNEWKEY0987654321zzzz");
    const after = await db.aiProvider.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.encryptedKey).not.toBe(before);
    expect(after.lastTestOk).toBeNull();
  });
});

describe("SSRF guard", () => {
  it("blocks private, local and non-https base URLs by default", () => {
    for (const u of ["http://localhost:11434", "https://127.0.0.1", "https://10.0.0.5", "https://192.168.1.2", "https://169.254.169.254", "https://172.16.0.1", "https://[::1]", "https://intranet", "https://x.internal", "http://example.com", "https://user:pw@example.com", "ftp://example.com", "not a url"]) {
      expect(() => assertSafeBaseUrl(u, false), u).toThrow();
    }
  });
  it("allows public https hosts, and local ones only when explicitly enabled", () => {
    expect(assertSafeBaseUrl("https://openrouter.ai/api", false).hostname).toBe("openrouter.ai");
    expect(assertSafeBaseUrl("http://localhost:11434", true).hostname).toBe("localhost");
  });
  it("addProvider rejects an unsafe base URL", async () => {
    await expect(addProvider(admin, { kind: "OPENAI_COMPATIBLE", label: "Local", model: "llama3", apiKey: "ollama-key-123", baseUrl: "https://169.254.169.254" })).rejects.toThrow(/blocked/i);
    await expect(addProvider(admin, { kind: "OPENAI_COMPATIBLE", label: "NoUrl", model: "llama3", apiKey: "ollama-key-123" })).rejects.toThrow(/required/i);
  });
});

describe("calling providers", () => {
  it("test connection sends the key only in the proper header and records the result", async () => {
    const p = (await listProviders(admin)).find((x) => x.kind === "GEMINI")!;
    await rotateKey(admin, p.id, KEY);
    const seen: Seen[] = [];
    const r = await testProvider(admin, p.id, db, fakeFetch(geminiOk, seen));
    expect(r.ok).toBe(true);
    expect(seen[0]!.url).toContain("generativelanguage.googleapis.com");
    expect(seen[0]!.url).not.toContain(KEY); // never in the URL
    expect(seen[0]!.headers["x-goog-api-key"]).toBe(KEY);
    const row = await db.aiProvider.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.lastTestOk).toBe(true);
  });

  it("provider errors never leak the key, even if the provider echoes it", async () => {
    const p = (await listProviders(admin)).find((x) => x.kind === "GEMINI")!;
    const r = await testProvider(admin, p.id, db, fakeFetch(() => new Response(JSON.stringify({ error: { message: `Invalid key ${KEY} supplied` } }), { status: 401 })));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/401/);
    expect(JSON.stringify(r)).not.toContain(KEY);
    const row = await db.aiProvider.findUniqueOrThrow({ where: { id: p.id } });
    expect(JSON.stringify(row)).not.toContain(KEY);
    expect(scrubSecret("token sk-abcdefghijkl and Bearer abcdefghijk12", "")).toBe("token [redacted] and [redacted]");
  });

  it("network failure becomes a safe message", async () => {
    const p = (await listProviders(admin))[0]!;
    const r = await testProvider(admin, p.id, db, fakeFetch(() => { throw new Error(`boom ${KEY}`); }));
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Could not reach the provider");
  });

  it("aiComplete uses the default provider, records metadata only, and enforces the daily limit", async () => {
    const p = (await listProviders(admin)).find((x) => x.kind === "GEMINI")!;
    await setDefaultProvider(admin, p.id);
    await updateProvider(admin, p.id, { dailyCallLimit: 2 });
    const before = await db.aiUsage.count({ where: { providerId: p.id } });
    const secretPrompt = "CONFIDENTIAL client budget 99999";
    const ok = fakeFetch(geminiOk);
    const used24 = (await listProviders(admin)).find((x) => x.id === p.id)!.calls24h;
    const room = Math.max(0, 2 - used24);
    for (let i = 0; i < room; i++) await aiComplete(admin, { prompt: secretPrompt, purpose: "t" }, db, ok);
    await expect(aiComplete(admin, { prompt: secretPrompt, purpose: "t" }, db, ok)).rejects.toThrow(/limit/i);
    const rows = await db.aiUsage.findMany({ where: { providerId: p.id } });
    expect(rows.length).toBeGreaterThanOrEqual(before);
    expect(JSON.stringify(rows)).not.toContain("CONFIDENTIAL");
    await updateProvider(admin, p.id, { dailyCallLimit: "" });
  });

  it("employees cannot call AI; with no provider the error is clear", async () => {
    await expect(aiComplete(emp, { prompt: "hi", purpose: "t" })).rejects.toBeInstanceOf(ForbiddenError);
    const all = await listProviders(admin);
    for (const x of all) await deleteProvider(admin, x.id);
    await expect(aiComplete(admin, { prompt: "hi", purpose: "t" }, db, fakeFetch(geminiOk))).rejects.toThrow(/No AI provider/);
  });
});
