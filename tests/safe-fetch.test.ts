import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isBlockedIp, safeFetch, SafeFetchError } from "@/lib/safe-fetch";

describe("isBlockedIp", () => {
  const blocked = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "::ffff:0:7f00:1", "64:ff9b:1::1", "fec0::1", "not-an-ip"];
  const open = ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8"];
  it.each(blocked)("blocks %s", (ip) => expect(isBlockedIp(ip)).toBe(true));
  it.each(open)("allows %s", (ip) => expect(isBlockedIp(ip)).toBe(false));
});

describe("safeFetch", () => {
  let server: http.Server;
  let base: string;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/redirect") { res.writeHead(302, { location: "http://169.254.169.254/" }).end(); return; }
      if (req.url === "/badstatus") { res.writeHead(600).end(); return; }
      if (req.url === "/big") { res.end("x".repeat(5000)); return; }
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ method: req.method, body, auth: req.headers.authorization ?? null })));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("refuses private, loopback, metadata and non-https targets by default", async () => {
    for (const u of [base, "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest/meta-data", "https://10.0.0.5/", "https://user:pw@example.com/", "https://example.com:8443/", "ftp://example.com/", "file:///etc/passwd", "not a url"]) {
      await expect(safeFetch(u), u).rejects.toBeInstanceOf(SafeFetchError);
    }
  });

  it("blocks a public-looking name that resolves to a private address (DNS rebinding), also if only one answer is private", async () => {
    await expect(safeFetch("https://rebind.example.com/", {}, { resolver: async () => [{ address: "10.0.0.5", family: 4 }] })).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(safeFetch("https://mixed.example.com/", {}, { resolver: async () => [{ address: "8.8.8.8", family: 4 }, { address: "127.0.0.1", family: 4 }] })).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(safeFetch("https://localhost/")).rejects.toBeInstanceOf(SafeFetchError); // real resolver: localhost -> loopback
  });

  it("with the admin opt-in a local server works; body and headers pass through; redirects are not followed; size is capped", async () => {
    const r = await safeFetch(`${base}/x`, { method: "POST", headers: { authorization: "Bearer k", "content-type": "application/json" }, body: JSON.stringify({ a: 1 }) }, { allowPrivate: true });
    expect(await r.json()).toEqual({ method: "POST", body: "{\"a\":1}", auth: "Bearer k" });
    const red = await safeFetch(`${base}/redirect`, {}, { allowPrivate: true });
    expect(red.status).toBe(302); // handed back, never followed
    await expect(safeFetch(`${base}/badstatus`, {}, { allowPrivate: true })).rejects.toMatchObject({ code: "NETWORK" }); // invalid status must reject, never crash
    const ac = new AbortController();
    ac.abort();
    await expect(safeFetch(`${base}/x`, { signal: ac.signal }, { allowPrivate: true })).rejects.toMatchObject({ name: "AbortError" });
    await expect(safeFetch(`${base}/big`, {}, { allowPrivate: true, maxBytes: 1000 })).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  it("the connection goes to the address that was validated (a second lookup cannot swap it)", async () => {
    let calls = 0;
    const port = (server.address() as AddressInfo).port;
    const resolver = async () => { calls += 1; return [{ address: "127.0.0.1", family: 4 }]; };
    const r = await safeFetch(`http://pinned.example.test:${port}/x`, {}, { allowPrivate: true, resolver });
    expect(r.status).toBe(200);
    expect(calls).toBe(1);
  });
});
describe("AI provider transport", () => {
  it("every provider call defaults to the guarded fetch, never the plain global fetch", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/server/ai-providers.ts", "utf8");
    expect(src).not.toMatch(/fetchImpl: FetchLike = fetch\b/);
    expect((src.match(/fetchImpl: FetchLike = guardedFetch/g) ?? []).length).toBe(2); // testProvider + aiComplete
  });
});
