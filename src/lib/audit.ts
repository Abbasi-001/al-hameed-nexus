import type { PrismaClient } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";

const SENSITIVE_KEYS = /pass(word)?|secret|token|api[-_]?key|authorization|cookie|hash/i;

/** Strip anything that looks like a credential before it can reach the audit log. */
export function scrub(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object") return value;
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => scrub(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.test(k) ? "[redacted]" : scrub(v, depth + 1);
  }
  return out;
}

export interface AuditInput {
  userId?: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  result?: "OK" | "DENIED" | "FAILED";
  correlationId?: string;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}

type AuditClient = Pick<PrismaClient, "auditEvent">;

export async function audit(input: AuditInput, client: AuditClient = defaultDb): Promise<void> {
  await client.auditEvent.create({
    data: {
      userId: input.userId ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      result: input.result ?? "OK",
      correlationId: input.correlationId,
      ip: input.ip ?? null,
      metadata: input.metadata ? (scrub(input.metadata) as object) : undefined,
    },
  });
}
