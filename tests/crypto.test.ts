import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret, redactSecret, rotateSecret } from "@/lib/crypto";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { formatMoney, sumMinor, toDecimalString, toMinor } from "@/lib/money";
import { scrub } from "@/lib/audit";

describe("AES-256-GCM secrets", () => {
  const key = randomBytes(32);
  it("round-trips and never stores plaintext", () => {
    const enc = encryptSecret("AIzaSyExampleKey123456", key);
    expect(enc).not.toContain("AIza");
    expect(decryptSecret(enc, key)).toBe("AIzaSyExampleKey123456");
  });
  it("uses a fresh IV each time", () => {
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });
  it("rejects tampered ciphertext (authenticated encryption)", () => {
    const parts = encryptSecret("secret", key).split(".");
    parts[4] = Buffer.from("tampered!").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
  });
  it("rejects the wrong key", () => {
    expect(() => decryptSecret(encryptSecret("secret", key), randomBytes(32))).toThrow();
  });
  it("supports key rotation", () => {
    const k2 = randomBytes(32);
    const rotated = rotateSecret(encryptSecret("secret", key), key, k2, "k2");
    expect(decryptSecret(rotated, k2)).toBe("secret");
    expect(() => decryptSecret(rotated, key)).toThrow();
  });
  it("redacts keys for display", () => {
    expect(redactSecret("AIzaSyABCDEFGHIJKLMNOP1234")).toBe("AIza************1234");
  });
});

describe("Argon2id passwords", () => {
  it("hashes with argon2id, unique salt, and verifies", async () => {
    const a = await hashPassword("Correct!Horse9Battery");
    const b = await hashPassword("Correct!Horse9Battery");
    expect(a.startsWith("$argon2id$")).toBe(true);
    expect(a).not.toBe(b);
    expect(await verifyPassword(a, "Correct!Horse9Battery")).toBe(true);
    expect(await verifyPassword(a, "wrong")).toBe(false);
  });
  it("enforces password policy", () => {
    expect(passwordProblems("short")).not.toHaveLength(0);
    expect(passwordProblems("Str0ng!Passw0rd#1")).toHaveLength(0);
  });
});

describe("money uses exact integer arithmetic", () => {
  it("avoids float errors", () => {
    expect(toDecimalString(sumMinor([toMinor("0.10"), toMinor("0.20")]))).toBe("0.30");
    expect(toDecimalString(toMinor("1234567.89"))).toBe("1234567.89");
    expect(formatMoney(toMinor("1250000"))).toBe("PKR 1,250,000.00");
  });
  it("rejects junk", () => {
    expect(() => toMinor("12.345")).toThrow();
    expect(() => toMinor("abc")).toThrow();
  });
});

describe("audit scrubbing", () => {
  it("never keeps credentials", () => {
    const out = scrub({ user: "a", password: "p", nested: { apiKey: "k", token: "t", ok: 1 } }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/"p"|"k"|"t"/);
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
  });
});
