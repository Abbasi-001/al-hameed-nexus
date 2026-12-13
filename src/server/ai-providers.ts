import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { safeFetch } from "@/lib/safe-fetch";
import { decryptSecret, encryptSecret, redactSecret } from "@/lib/crypto";

type Actor = { id: string; role: Role };
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
/** Default transport: DNS-pinned, public-addresses-only (private hosts only when the admin set NEXUS_AI_ALLOW_PRIVATE=true). */
const guardedFetch: FetchLike = (url, init) => safeFetch(url, init, { allowPrivate: process.env.NEXUS_AI_ALLOW_PRIVATE === "true" });

export const KINDS = ["GEMINI", "OPENAI", "ANTHROPIC", "OPENAI_COMPATIBLE"] as const;
export type Kind = (typeof KINDS)[number];

const GEMINI_THINKING_HEADROOM = 2048;

export const KIND_INFO: Record<Kind, { label: string; defaultModel: string; hint: string }> = {
  GEMINI: { label: "Google Gemini", defaultModel: "gemini-3.8-flash", hint: "API key from Google AI Studio" },
  OPENAI: { label: "OpenAI", defaultModel: "gpt-4o-mini", hint: "API key from platform.openai.com" },
  ANTHROPIC: { label: "Anthropic Claude", defaultModel: "claude-sonnet-5-5", hint: "API key from console.anthropic.com" },
  OPENAI_COMPATIBLE: { label: "OpenAI-compatible (xAI Grok, NVIDIA, OpenRouter, DeepSeek, Ollama…)", defaultModel: "", hint: "Any service that speaks the OpenAI chat-completions protocol. Enter its Base URL WITHOUT /v1 (e.g. https://api.x.ai, https://integrate.api.nvidia.com, https://openrouter.ai/api) and the exact model name from that provider's documentation." },
};

export class AiError extends Error {
  constructor(message: string, readonly code: "NOT_FOUND" | "INVALID" | "NO_PROVIDER" | "LIMIT" | "PROVIDER" = "INVALID") {
    super(message);
    this.name = "AiError";
  }
}

/** Remove every trace of a secret from text before it can reach logs, errors or the UI. */
export function scrubSecret(text: string, secret: string): string {
  let out = text;
  if (secret) out = out.split(secret).join("[redacted]");
  return out.replace(/(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,})/g, "[redacted]");
}

/**
 * Custom base URLs are an SSRF risk (the server would call whatever host it is pointed at).
 * Default: public HTTPS hosts only. Local/private hosts (e.g. Ollama on this PC) need NEXUS_AI_ALLOW_PRIVATE=true.
 */
export function assertSafeBaseUrl(raw: string, allowPrivate = process.env.NEXUS_AI_ALLOW_PRIVATE === "true"): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new AiError("Base URL is not a valid URL");
  }
  if (u.username || u.password) throw new AiError("Base URL must not contain credentials");
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const priv =
    host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local") ||
    /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^0\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === "::1" || host === "::" || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host) ||
    /^::ffff:/.test(host) || !/[.:]/.test(host);
  if (priv && !allowPrivate) throw new AiError("Private/local addresses are blocked. Set NEXUS_AI_ALLOW_PRIVATE=true on the server to allow a local model.");
  if (u.protocol !== "https:" && !(allowPrivate && u.protocol === "http:")) throw new AiError("Base URL must use https");
  return u;
}

const providerInput = z.object({
  kind: z.enum(KINDS),
  label: z.string().trim().min(2).max(60),
  model: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9._:\/-]+$/, "Model name has invalid characters"),
  apiKey: z.string().trim().min(8, "Key looks too short").max(500).regex(/^\S+$/, "Key must not contain spaces"),
  baseUrl: z.string().trim().max(300).optional().transform((v) => v || null),
  dailyCallLimit: z.union([z.literal(""), z.coerce.number().int().min(1).max(1_000_000)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
});

function resolveBase(kind: Kind, baseUrl: string | null): string | null {
  if (kind !== "OPENAI_COMPATIBLE") return null; // known providers always use their official endpoint
  if (!baseUrl) throw new AiError("Base URL is required for OpenAI-compatible providers");
  return assertSafeBaseUrl(baseUrl).toString().replace(/\/+$/, "").replace(/\/v1$/, ""); // "/v1/chat/completions" is appended later
}

/** Public shape: NEVER includes the ciphertext or the key. */
const PUBLIC = {
  id: true, kind: true, label: true, model: true, baseUrl: true, keyHint: true, enabled: true, isDefault: true, dailyCallLimit: true,
  lastTestAt: true, lastTestOk: true, lastTestError: true, createdAt: true,
} as const;

export async function addProvider(actor: Actor, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "ai.configure");
  const d = providerInput.parse(raw);
  const baseUrl = resolveBase(d.kind, d.baseUrl);
  const hasAny = (await client.aiProvider.count()) > 0;
  const p = await client.aiProvider.create({
    data: { kind: d.kind, label: d.label, model: d.model, baseUrl, encryptedKey: encryptSecret(d.apiKey), keyHint: redactSecret(d.apiKey), dailyCallLimit: d.dailyCallLimit, createdById: actor.id, isDefault: !hasAny },
    select: PUBLIC,
  });
  await audit({ userId: actor.id, action: "ai.provider_added", entity: "AiProvider", entityId: p.id, metadata: { kind: d.kind, model: d.model } }, client);
  return p;
}

export async function listProviders(actor: Actor, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "ai.configure");
  const since = new Date(Date.now() - 24 * 3600_000);
  const [rows, usage] = await Promise.all([
    client.aiProvider.findMany({ orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: PUBLIC }),
    client.aiUsage.groupBy({ by: ["providerId"], where: { at: { gte: since } }, _count: { _all: true } }),
  ]);
  return rows.map((r) => ({ ...r, calls24h: usage.find((u) => u.providerId === r.id)?._count._all ?? 0 }));
}

export async function rotateKey(actor: Actor, id: string, apiKeyRaw: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "ai.configure");
  const apiKey = providerInput.shape.apiKey.parse(apiKeyRaw);
  const r = await client.aiProvider.updateMany({ where: { id }, data: { encryptedKey: encryptSecret(apiKey), keyHint: redactSecret(apiKey), lastTestOk: null, lastTestAt: null, lastTestError: null } });
  if (r.count !== 1) throw new AiError("Provider not found", "NOT_FOUND");
  await audit({ userId: actor.id, action: "ai.key_rotated", entity: "AiProvider", entityId: id }, client);
}

export async function updateProvider(actor: Actor, id: string, raw: { label?: unknown; model?: unknown; dailyCallLimit?: unknown; enabled?: unknown }, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "ai.configure");
  const patch = z.object({
    label: providerInput.shape.label.optional(),
    model: providerInput.shape.model.optional(),
    dailyCallLimit: providerInput.shape.dailyCallLimit,
    enabled: z.boolean().optional(),
  }).parse(raw);
  const data: Record<string, unknown> = {};
  if (patch.label !== undefined) data.label = patch.label;
  if (patch.model !== undefined) data.model = patch.model;
  if (raw.dailyCallLimit !== undefined) data.dailyCallLimit = patch.dailyCallLimit;
  if (patch.enabled !== undefined) {
    data.enabled = patch.enabled;
    if (!patch.enabled) data.isDefault = false; // a disabled provider can never be the default
  }
  const r = await client.aiProvider.updateMany({ where: { id }, data });
  if (r.count !== 1) throw new AiError("Provider not found", "NOT_FOUND");
  await audit({ userId: actor.id, action: "ai.provider_updated", entity: "AiProvider", entityId: id, metadata: { fields: Object.keys(data) } }, client);
}

export async function setDefaultProvider(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "ai.configure");
  await client.$transaction(async (tx) => {
    const p = await tx.aiProvider.findUnique({ where: { id }, select: { enabled: true } });
    if (!p) throw new AiError("Provider not found", "NOT_FOUND");
    if (!p.enabled) throw new AiError("Enable the provider before making it the default");
    await tx.aiProvider.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    await tx.aiProvider.update({ where: { id }, data: { isDefault: true } });
  });
  await audit({ userId: actor.id, action: "ai.default_changed", entity: "AiProvider", entityId: id }, client);
}

export async function deleteProvider(actor: Actor, id: string, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "ai.configure");
  const r = await client.aiProvider.deleteMany({ where: { id } });
  if (r.count !== 1) throw new AiError("Provider not found", "NOT_FOUND");
  await audit({ userId: actor.id, action: "ai.provider_deleted", entity: "AiProvider", entityId: id }, client);
}

export interface CompletionRequest { prompt: string; system?: string; maxTokens?: number }

interface Call { url: string; init: RequestInit; extract: (json: unknown) => string }

function buildCall(p: { kind: Kind; model: string; baseUrl: string | null }, key: string, r: CompletionRequest): Call {
  const max = Math.min(Math.max(r.maxTokens ?? 512, 1), 4096);
  const json = (headers: Record<string, string>, body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (p.kind === "GEMINI") {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(p.model)}:generateContent`,
      init: json({ "x-goog-api-key": key }, { contents: [{ role: "user", parts: [{ text: r.prompt }] }], ...(r.system ? { systemInstruction: { parts: [{ text: r.system }] } } : {}), generationConfig: { maxOutputTokens: max + GEMINI_THINKING_HEADROOM } }), // newer Gemini models count their hidden "thinking" tokens in this limit; without headroom a short reply can come back empty
      extract: (j) => ((j as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }).candidates?.[0]?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? "").join(""),
    };
  }
  if (p.kind === "ANTHROPIC") {
    return {
      url: "https://api.anthropic.com/v1/messages",
      init: json({ "x-api-key": key, "anthropic-version": "2023-06-01" }, { model: p.model, max_tokens: max, ...(r.system ? { system: r.system } : {}), messages: [{ role: "user", content: r.prompt }] }),
      extract: (j) => ((j as { content?: { text?: string }[] }).content ?? []).map((x) => x.text ?? "").join(""),
    };
  }
  const base = p.kind === "OPENAI" ? "https://api.openai.com" : p.baseUrl!;
  return {
    url: `${base}/v1/chat/completions`,
    init: json({ authorization: `Bearer ${key}` }, { model: p.model, max_tokens: max, messages: [...(r.system ? [{ role: "system", content: r.system }] : []), { role: "user", content: r.prompt }] }),
    extract: (j) => (j as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "",
  };
}

/** Calls the provider. All failures are converted to safe messages (the key can never appear in them). */
async function callProvider(p: { kind: Kind; model: string; baseUrl: string | null; encryptedKey: string }, r: CompletionRequest, fetchImpl: FetchLike): Promise<string> {
  const key = decryptSecret(p.encryptedKey);
  if (p.kind === "OPENAI_COMPATIBLE") assertSafeBaseUrl(p.baseUrl ?? ""); // re-check at call time too
  const call = buildCall(p, key, r);
  let res: Response;
  try {
    res = await fetchImpl(call.url, call.init);
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new AiError(timeout ? "The provider did not answer in time" : `Could not reach the provider${e instanceof Error && e.name === "SafeFetchError" ? ` - ${e.message}` : ""}`, "PROVIDER");
  }
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    let detail = "";
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string };
      detail = typeof j.error === "string" ? j.error : j.error?.message ?? "";
    } catch { /* not JSON */ }
    const safe = scrubSecret(detail, key).slice(0, 160);
    const hint = res.status === 401 || res.status === 403 ? " (check the API key)" : res.status === 429 ? " (rate limited or out of quota)" : "";
    throw new AiError(`Provider returned HTTP ${res.status}${hint}${safe ? `: ${safe}` : ""}`, "PROVIDER");
  }
  try {
    const out = call.extract(JSON.parse(text));
    if (!out) throw new Error("empty");
    return out;
  } catch {
    throw new AiError("The provider answered in an unexpected format", "PROVIDER");
  }
}

/** Admin "Test connection": one tiny request; result stored on the provider row. */
export async function testProvider(actor: Actor, id: string, client: PrismaClient = defaultDb, fetchImpl: FetchLike = guardedFetch) {
  assertCan(actor.role, "ai.configure");
  const p = await client.aiProvider.findUnique({ where: { id } });
  if (!p) throw new AiError("Provider not found", "NOT_FOUND");
  const started = Date.now();
  let ok = false;
  let error: string | null = null;
  try {
    const out = await callProvider(p, { prompt: "Reply with the single word OK.", maxTokens: 16 }, fetchImpl);
    ok = out.length > 0;
  } catch (e) {
    error = e instanceof AiError ? e.message : "Test failed";
  }
  await client.aiProvider.update({ where: { id }, data: { lastTestAt: new Date(), lastTestOk: ok, lastTestError: error } });
  await client.aiUsage.create({ data: { providerId: id, userId: actor.id, purpose: "test", promptChars: 30, outputChars: 0, ok, latencyMs: Date.now() - started } });
  await audit({ userId: actor.id, action: "ai.provider_tested", entity: "AiProvider", entityId: id, result: ok ? "OK" : "FAILED" }, client);
  return { ok, error, latencyMs: Date.now() - started };
}

/**
 * The one entry point every AI feature uses. Picks the default enabled provider, enforces the daily limit,
 * records metadata (never the prompt or the answer).
 */
export async function aiComplete(actor: Actor, req: CompletionRequest & { purpose: string }, client: PrismaClient = defaultDb, fetchImpl: FetchLike = guardedFetch) {
  assertCan(actor.role, "ai.use");
  const prompt = z.string().min(1).max(20_000).parse(req.prompt);
  const p = await client.aiProvider.findFirst({ where: { isDefault: true, enabled: true } });
  if (!p) throw new AiError("No AI provider is configured. An administrator can add one under AI settings.", "NO_PROVIDER");
  if (p.dailyCallLimit) {
    const used = await client.aiUsage.count({ where: { providerId: p.id, at: { gte: new Date(Date.now() - 24 * 3600_000) } } });
    if (used >= p.dailyCallLimit) throw new AiError("Daily AI call limit reached for this provider", "LIMIT");
  }
  const started = Date.now();
  let output = "";
  let ok = false;
  try {
    output = await callProvider(p, { ...req, prompt }, fetchImpl);
    ok = true;
    return { text: output, provider: p.label, providerId: p.id, model: p.model };
  } finally {
    await client.aiUsage.create({ data: { providerId: p.id, userId: actor.id, purpose: req.purpose.slice(0, 60), promptChars: prompt.length, outputChars: output.length, ok, latencyMs: Date.now() - started } });
  }
}
