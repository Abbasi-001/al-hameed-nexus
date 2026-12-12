import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/manifest.webmanifest/route";

const pub = (p: string) => join(process.cwd(), "public", p);

describe("PWA", () => {
  it("manifest is installable: name, standalone, start url, existing icons incl. 192, 512 and maskable", async () => {
    const res = GET();
    expect(res.headers.get("content-type")).toBe("application/manifest+json");
    const m = (await res.json()) as { name: string; display: string; start_url: string; scope: string; icons: { src: string; sizes: string; purpose?: string }[] };
    expect(m.name).toBe("Al-Hameed Nexus");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    const sizes = m.icons.map((i) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const i of m.icons) expect(existsSync(pub(i.src.replace(/^\//, "")))).toBe(true);
  });

  it("service worker only serves an offline fallback and never caches business data", () => {
    const sw = readFileSync(pub("sw.js"), "utf8");
    expect(sw).toContain('req.mode !== "navigate"');
    expect(sw).toContain("/offline.html");
    expect(sw).not.toMatch(/cache\.put|\.put\(/); // nothing is added to a cache at runtime
    expect(sw).not.toMatch(/\/api\//);
    for (const f of ["offline.html", "offline.css"]) expect(existsSync(pub(f))).toBe(true);
    for (const asset of ["/offline.html", "/offline.css", "/icons/icon-192.png"]) expect(sw).toContain(asset);
  });

  it("offline page needs no inline style or script (page CSP forbids them)", () => {
    const html = readFileSync(pub("offline.html"), "utf8");
    expect(html).not.toMatch(/<script|<style|style=/i);
  });
});