/**
 *   npm run db:grants
 * Grants the least-privilege app role access to the tables. Connects with MIGRATION_DATABASE_URL (the OWNER role).
 * The app role name comes from NEXUS_APP_DB_ROLE (default: nexus_app). Run after every `prisma migrate deploy`.
 */
import pg from "pg";
import { applyGrants } from "@/server/db-grants";

async function main() {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("MIGRATION_DATABASE_URL (the owner role) is not set; see docs/database-roles.md");
  const role = process.env.NEXUS_APP_DB_ROLE ?? "nexus_app";
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await applyGrants(client, role);
    console.log(`Granted least-privilege access to role "${role}".`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});