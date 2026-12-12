import { decideReversal, requestReversal } from "@/server/reversals";
import { execSync } from "node:child_process";
import pg from "pg";
import { createDb } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { DEFAULT_ACCOUNTS } from "@/server/chart-of-accounts";

export const db = createDb();
export const STRONG = "Str0ng!Passw0rd#1";

let n = 0;
export const uniq = (p = "x") => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

/** Creates an empty, fully migrated UTF8 database next to the shared test one (for tests that need a pristine DB). */
export async function freshDatabase(name: string): Promise<string> {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();
  const u = new URL(process.env.DATABASE_URL!);
  u.pathname = `/${name}`;
  const url = u.toString();
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });
  return url;
}

export async function makeUser(role: Role = "SUPER_ADMIN", password = STRONG, client: PrismaClient = db) {
  const u = uniq("u");
  return client.user.create({
    data: { username: u, email: `${u}@example.test`, name: `User ${u}`, passwordHash: await hashPassword(password), role },
  });
}

export async function ensureAccounts() {
  await db.account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a })), skipDuplicates: true });
}

/** Full maker-checker reversal with two fresh admins who did not enter the original: request, then approve. */
export async function reverseVia(entryId: string, reason: string, client: PrismaClient = db) {
  const requester = { id: (await makeUser("SUPER_ADMIN", STRONG, client)).id, role: "SUPER_ADMIN" as const };
  const approver = { id: (await makeUser("SUPER_ADMIN", STRONG, client)).id, role: "SUPER_ADMIN" as const };
  await requestReversal(requester, entryId, reason, client);
  const pending = await client.reversalRequest.findFirstOrThrow({ where: { entryId, status: "PENDING" } });
  const rev = await decideReversal(approver, pending.id, "APPROVE", undefined, client);
  if (!rev) throw new Error("reversal was not posted");
  return rev;
}
