import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSessionUser, SESSION_TTL_MS, type SessionUser } from "@/server/auth";
import { assertCan, ForbiddenError, type Permission } from "@/lib/rbac";
import { randomUUID } from "node:crypto";

export const COOKIE = "nexus_session";

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NEXUS_HTTPS === "true" || process.env.NODE_ENV === "production" && process.env.NEXUS_HTTPS !== "false",
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<SessionUser | null> {
  return getSessionUser((await cookies()).get(COOKIE)?.value);
}

export async function requireUser(permission?: Permission, opts: { allowPasswordChange?: boolean } = {}): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Not signed in");
  // After an administrator-issued temporary password nothing works until the user chooses their own.
  if (user.mustChangePassword && !opts.allowPasswordChange) throw new HttpError(403, "You must change your password first");
  if (permission) assertCan(user.role, permission);
  return user;
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** CSRF defence for cookie-authenticated mutations: Origin must match Host (plus SameSite=Strict cookie). */
export async function assertSameOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("host");
  let originHost: string | null = null;
  try { originHost = origin ? new URL(origin).host : null; } catch { /* "null" or malformed origin */ }
  if (!originHost || !host || originHost !== host) throw new HttpError(403, "Cross-origin request blocked");
}

const MAX_UPLOAD_BODY = 26 * 1024 * 1024; // 25 MB file cap + multipart overhead

/** Refuse oversized upload bodies BEFORE they are parsed into memory. */
export function assertUploadSize(req: Request) {
  const len = Number(req.headers.get("content-length"));
  if (!Number.isFinite(len) || len <= 0 || len > MAX_UPLOAD_BODY) throw new HttpError(413, "File is too large (25 MB maximum)");
}

export async function clientInfo() {
  const h = await headers();
  return {
    // X-Forwarded-For is client-controlled; honour it only when a trusted reverse proxy is configured.
    // Behind a reverse proxy, or in office-network (-Lan) mode where Next.js fills x-forwarded-for with the real socket address, each computer gets its own rate-limit key. Otherwise everyone would share one key ("local") and a handful of employees would lock each other out.
    ip: process.env.NEXUS_TRUST_PROXY === "true" || process.env.NEXUS_LAN === "true" ? (h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local") : "local",
    userAgent: h.get("user-agent"),
    correlationId: h.get("x-request-id") ?? randomUUID(),
  };
}

/** JSON bodies are small by design (the largest is a pasted 200,000-character prospect list). Refuse bigger ones before buffering them. */
export const MAX_JSON_BODY = 1_000_000;
export async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_JSON_BODY) throw new HttpError(413, "Request is too large");
  if (!req.body) return {};
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_JSON_BODY) { await reader.cancel().catch(() => undefined); throw new HttpError(413, "Request is too large"); }
    chunks.push(value);
  }
  try { const v = JSON.parse(Buffer.concat(chunks).toString("utf8")); return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}; } catch { return {}; }
}

/** Authenticated, CSRF-checked JSON mutation. Services perform the fine-grained permission checks. */
export function mutation<T>(req: Request, fn: (ctx: { user: SessionUser; body: Record<string, unknown> }) => Promise<T>, opts: { allowPasswordChange?: boolean } = {}) {
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser(undefined, opts);
    const body = await readJsonBody(req);
    return fn({ user, body });
  })();
}

/** Wrap a route handler: consistent JSON errors, no stack traces or internals leaked. */
export function route<T>(fn: () => Promise<T>) {
  return async () => {
    try {
      return NextResponse.json(await fn());
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      if (e instanceof ZodError) return NextResponse.json({ error: "Invalid input", issues: e.issues.map((i) => i.message) }, { status: 400 });
      const known = e as { name?: string; message?: string; code?: string };
      if (known.code === "P2002") return NextResponse.json({ error: "This record already exists or was changed by someone else. Refresh and retry." }, { status: 409 });
      if (known.code === "P2025" || ((known.name === "ProjectError" || known.name === "SalesError" || known.name === "InventoryError" || known.name === "WorkError" || known.name === "DocumentError" || known.name === "AiError") && known.code === "NOT_FOUND")) return NextResponse.json({ error: "Not found" }, { status: 404 });
      if (["SetupError", "AuthError", "InviteError", "LedgerError", "ProjectError", "SalesError", "InventoryError", "StorageError", "WorkError", "DocumentError", "BackupError", "AiError", "MailError"].includes(known.name ?? "")) {
        const status =
          known.code === "ALREADY_INITIALIZED" ? 409 : known.code === "RATE_LIMITED" || known.code === "LIMIT" ? 429 : known.code === "LOCKED" ? 423 : known.code === "INVALID" && known.name === "AuthError" ? 401 : 400;
        return NextResponse.json({ error: known.message }, { status });
      }
      // DB-level ledger guards (closed period, forward-only close) surface as a friendly 400, not a 500.
      if (typeof known.message === "string" && /Period is closed|closed period cannot be reopened/i.test(known.message)) return NextResponse.json({ error: "This accounting period is closed." }, { status: 400 });
      if (typeof known.message === "string" && /Not enough stock/i.test(known.message)) return NextResponse.json({ error: "Not enough stock for this movement." }, { status: 400 });
      console.error("Unhandled route error", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
  };
}
