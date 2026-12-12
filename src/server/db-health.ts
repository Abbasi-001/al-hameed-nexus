import { db } from "@/lib/db";
import { dbPrivilegeStatus } from "@/server/db-grants";

export async function databaseHealth() {
  const started = performance.now();
  const [info] = await db.$queryRaw<{ version: string; size: string }[]>`
    SELECT current_setting('server_version') AS version, pg_size_pretty(pg_database_size(current_database())) AS size`;
  const latencyMs = Math.round(performance.now() - started);
  const [enc] = await db.$queryRaw<{ encoding: string }[]>`SELECT pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname = current_database()`;
  const tables = await db.$queryRaw<{ name: string; rows: bigint }[]>`SELECT relname AS name, n_live_tup AS rows FROM pg_stat_user_tables ORDER BY relname`;
  const migrations = await db.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`SELECT migration_name, finished_at FROM _prisma_migrations WHERE rolled_back_at IS NULL ORDER BY started_at`;
  const access = await dbPrivilegeStatus(db);
  return { access, version: info?.version ?? "?", size: info?.size ?? "?", latencyMs, encoding: enc?.encoding ?? "?", tables, migrations };
}
