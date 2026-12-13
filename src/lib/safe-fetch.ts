import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/** Thrown for every blocked or failed outbound request; messages never contain request headers or keys. */
export class SafeFetchError extends Error {
  constructor(message: string, readonly code: "BLOCKED" | "INVALID" | "TOO_LARGE" | "NETWORK" = "BLOCKED") {
    super(message);
    this.name = "SafeFetchError";
  }
}

const V4_BLOCKS: [number, number][] = [ // [network, prefix length]
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24],
  [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

function v4ToInt(ip: string): number | null {
  const p = ip.split(".");
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  const [a = 0, b = 0, c = 0, d = 0] = p.map(Number);
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0] ?? "";
  const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const quad = dotted[1] ?? "";
    const n = v4ToInt(quad);
    if (n === null) return null;
    s = s.slice(0, -quad.length) + ((n >>> 16).toString(16)) + ":" + ((n & 0xffff).toString(16));
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const all = [...head, ...Array<string>(fill).fill("0"), ...tail];
  const out = all.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return out.length === 8 && out.every((x) => !Number.isNaN(x)) ? out : null;
}

/** True for any address that is not a normal public unicast address (loopback, private, link-local, metadata, CGNAT, multicast, mapped/embedded forms). */
export function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return n === null || V4_BLOCKS.some(([net_, bits]) => (n >>> (32 - bits)) === (net_ >>> (32 - bits)));
  }
  if (!net.isIPv6(ip)) return true;
  const groups = v6Groups(ip);
  if (!groups) return true;
  const g = groups as [number, number, number, number, number, number, number, number];
  const embedded = (hi: number, lo: number) => isBlockedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return embedded(g[6], g[7]); // ::ffff:a.b.c.d, ::a.b.c.d (also ::, ::1)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return embedded(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embedded(g[1], g[2]); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[4] === 0xffff && g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0) return embedded(g[6], g[7]); // ::ffff:0:a.b.c.d (SIIT)
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // 64:ff9b:1::/48 local-use NAT64
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00 || (g[0] === 0x2001 && g[1] === 0xdb8) || (g[0] === 0x100 && g.slice(1, 4).every((x) => x === 0));
}

type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;
const systemResolver: Resolver = (host) => dns.promises.lookup(host, { all: true, verbatim: true });

export interface SafeFetchOptions { allowPrivate?: boolean; maxBytes?: number; timeoutMs?: number; resolver?: Resolver }

/**
 * Outbound HTTP(S) for the server (AI providers, integrations) that cannot be turned against the internal network.
 * - https only (http only when allowPrivate), no URL credentials, port 443 only unless allowPrivate;
 * - the name is resolved ONCE inside the socket's lookup hook, every address must be public, and the connection goes to
 *   exactly the address that was checked (no second lookup, so DNS rebinding cannot swap it);
 * - redirects are never followed; response size is capped and a silent connection (no data for timeoutMs) is cut; callers that need a total deadline pass init.signal (AbortSignal.timeout).
 */
export async function safeFetch(input: string | URL, init: RequestInit = {}, opts: SafeFetchOptions = {}): Promise<Response> {
  const { allowPrivate = false, maxBytes = 2 * 1024 * 1024, timeoutMs = 30_000, resolver = systemResolver } = opts;
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    throw new SafeFetchError("Not a valid URL", "INVALID");
  }
  if (u.username || u.password) throw new SafeFetchError("URLs with credentials are not allowed", "INVALID");
  const secure = u.protocol === "https:";
  if (!secure && !(allowPrivate && u.protocol === "http:")) throw new SafeFetchError("Only https is allowed");
  if (!allowPrivate && u.port && u.port !== "443") throw new SafeFetchError("Only port 443 is allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !allowPrivate && isBlockedIp(host)) throw new SafeFetchError("Private or local addresses are blocked");

  const lookup = (hostname: string, o: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
    resolver(hostname).then((addrs) => {
      const ok = allowPrivate ? addrs : addrs.filter((a) => !isBlockedIp(a.address));
      if (!addrs.length || (!allowPrivate && ok.length !== addrs.length)) return cb(new SafeFetchError("Host resolves to a private or local address"));
      const first = ok[0];
      if (o.all) cb(null, ok);
      else if (first) cb(null, first.address, first.family);
      else cb(new SafeFetchError("Host resolves to a private or local address"));
    }, () => cb(new SafeFetchError("Host could not be resolved", "NETWORK")));
  };

  const body = init.body == null ? undefined : typeof init.body === "string" ? init.body : init.body instanceof Uint8Array ? init.body : null;
  if (body === null) throw new SafeFetchError("Unsupported request body", "INVALID");
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((v, k) => { headers[k] = v; });

  if (init.signal?.aborted) { const e = new Error("aborted"); e.name = "AbortError"; throw e; }
  return new Promise<Response>((resolve, reject) => {
    const lib = secure ? https : http;
    const req = lib.request({ protocol: u.protocol, hostname: host, port: u.port || (secure ? 443 : 80), path: `${u.pathname}${u.search}`, method: init.method ?? "GET", headers, agent: false, lookup: lookup as never, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(); reject(new SafeFetchError("Response is too large", "TOO_LARGE")); return; }
        chunks.push(c);
      });
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status > 599) { reject(new SafeFetchError("Server sent an invalid HTTP status", "NETWORK")); return; } // new Response() would throw outside any handler
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h.set(k, Array.isArray(v) ? v.join(", ") : v);
        resolve(new Response([101, 204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: h }));
      });
      res.on("error", () => reject(new SafeFetchError("Connection failed", "NETWORK")));
    });
    req.on("timeout", () => { const e = new Error("timeout"); e.name = "TimeoutError"; req.destroy(e); });
    req.on("error", (e) => { const code = (e as NodeJS.ErrnoException).code; reject(e instanceof SafeFetchError || e.name === "TimeoutError" ? e : new SafeFetchError(code && /^[A-Z0-9_]{3,40}$/.test(code) ? `Connection failed (${code})` : "Connection failed", "NETWORK")); });
    init.signal?.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; req.destroy(e); }, { once: true });
    if (body !== undefined) req.write(body);
    req.end();
  });
}