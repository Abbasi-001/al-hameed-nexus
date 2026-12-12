import type { Prisma } from "@/generated/prisma/client";

/** Sequential human-readable ids (CL-0001, PR-0001, EMP-0001); safe under concurrency (row-level increment). */
export async function nextCode(tx: Prisma.TransactionClient, prefix: "CL" | "PR" | "EMP" | "LD" | "QT" | "MT"): Promise<string> {
  const c = await tx.counter.upsert({ where: { key: `code-${prefix}` }, update: { value: { increment: 1 } }, create: { key: `code-${prefix}`, value: 1 } });
  return `${prefix}-${String(c.value).padStart(4, "0")}`;
}
