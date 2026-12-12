import { describe, expect, it } from "vitest";
import { buildCsp, newNonce } from "@/lib/csp";

describe("content security policy", () => {
  it("production policy has a nonce and no unsafe-inline/unsafe-eval for scripts or style elements", () => {
    const csp = buildCsp("abc123");
    const dir = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
    expect(dir("script-src")).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(dir("style-src")).toBe("style-src 'self' 'nonce-abc123'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/);
    expect(dir("style-src-attr")).toBe("style-src-attr 'unsafe-inline'"); // attributes only (progress bars)
    for (const must of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "frame-src 'none'"]) expect(csp).toContain(must);
    expect(csp).not.toContain("ws:");
  });

  it("only development adds unsafe-eval and websockets", () => {
    const dev = buildCsp("n", true);
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain("ws:");
  });

  it("nonces are unpredictable and unique per request", () => {
    const set = new Set(Array.from({ length: 200 }, newNonce));
    expect(set.size).toBe(200);
    expect([...set][0]).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});