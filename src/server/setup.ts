import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { rateLimit } from "@/lib/ratelimit";
import type { PrismaClient } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { hashPassword, passwordProblems } from "@/lib/password";
import { audit } from "@/lib/audit";
import { DEFAULT_ACCOUNTS } from "@/server/chart-of-accounts";

export const setupSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "3-32 chars: a-z 0-9 . _ -"),
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(12).max(200),
    confirmPassword: z.string(),
    companyName: z.string().trim().min(2).max(120).default("Al-Hameed Construction"),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

export class SetupError extends Error {
  constructor(message: string, readonly code: "ALREADY_INITIALIZED" | "WEAK_PASSWORD" | "INVALID") {
    super(message);
    this.name = "SetupError";
  }
}

/** When NEXUS_SETUP_TOKEN is set (the installer sets it), first-admin creation needs that one-time key. */
export function setupKeyRequired(): boolean {
  return Boolean(process.env.NEXUS_SETUP_TOKEN);
}

function assertSetupKey(raw: unknown, ip: string | null) {
  const expected = process.env.NEXUS_SETUP_TOKEN;
  if (!expected) return;
  if (!rateLimit(`setup:ip:${ip ?? "?"}`, 10, 60 * 60_000).ok) throw new SetupError("Too many attempts. Try again later.", "INVALID");
  const given = String((raw as { setupKey?: unknown } | null)?.setupKey ?? "").trim();
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  if (!timingSafeEqual(a, b)) throw new SetupError("Invalid setup key", "INVALID");
}

export async function isInitialized(client: PrismaClient = defaultDb): Promise<boolean> {
  const row = await client.installation.findUnique({ where: { id: 1 } });
  return row?.initialized === true;
}

/**
 * Atomic first Super Admin creation.
 * The compare-and-set on Installation.initialized (false -> true) is a single SQL UPDATE,
 * so of any number of concurrent attempts exactly one can win; the rest roll back.
 */
export async function initializeInstallation(raw: unknown, ip: string | null, client: PrismaClient = defaultDb) {
  assertSetupKey(raw, ip);
  const parsed = setupSchema.safeParse(raw);
  if (!parsed.success) throw new SetupError(parsed.error.issues.map((i) => i.message).join("; "), "INVALID");
  const input = parsed.data;
  const problems = passwordProblems(input.password);
  if (problems.length) throw new SetupError(`Password needs ${problems.join(", ")}`, "WEAK_PASSWORD");

  const passwordHash = await hashPassword(input.password); // outside the TX: slow on purpose

  return client.$transaction(async (tx) => {
    await tx.installation.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
    const claimed = await tx.installation.updateMany({ where: { id: 1, initialized: false }, data: { initialized: true, initializedAt: new Date() } });
    if (claimed.count !== 1) throw new SetupError("Installation already initialized", "ALREADY_INITIALIZED");
    if ((await tx.user.count({ where: { role: "SUPER_ADMIN" } })) > 0) throw new SetupError("Installation already initialized", "ALREADY_INITIALIZED");

    const user = await tx.user.create({
      data: { name: input.name, username: input.username, email: input.email, passwordHash, role: "SUPER_ADMIN", status: "ACTIVE" },
      select: { id: true, username: true, email: true, name: true },
    });
    await tx.company.upsert({ where: { id: 1 }, update: { name: input.companyName }, create: { id: 1, name: input.companyName } });
    await tx.account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a })), skipDuplicates: true });
    await audit({ userId: user.id, action: "setup.first_admin_created", entity: "User", entityId: user.id, ip }, tx);
    return user;
  });
}
