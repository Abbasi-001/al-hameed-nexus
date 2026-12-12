/**
 * Break-glass: turn the company two-step sign-in policy OFF from the server console (e.g. SMTP stopped working and
 * administrators can no longer receive codes).  Needs shell access to the server and its .env, so it is not a web feature.
 *
 *   npm run auth:2fa-off
 *
 * Per-account opt-ins are NOT changed; an account that opted in still needs working email.
 */
import { createDb } from "@/lib/db";
import { audit } from "@/lib/audit";

async function main() {
  const db = createDb();
  try {
    const before = await db.company.findUnique({ where: { id: 1 }, select: { twoFactorPolicy: true } });
    await db.company.updateMany({ where: { id: 1 }, data: { twoFactorPolicy: "OFF" } });
    await audit({ action: "company.two_factor_policy", entity: "Company", entityId: "1", metadata: { from: before?.twoFactorPolicy ?? "OFF", to: "OFF", via: "console break-glass" } }, db);
    console.log(`Company two-step policy: ${before?.twoFactorPolicy ?? "OFF"} -> OFF`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});