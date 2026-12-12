/**
 * Least-privilege database access. Two PostgreSQL roles:
 *  - OWNER role (owns the tables): used ONLY for `prisma migrate deploy`, backup restore and these grants (MIGRATION_DATABASE_URL).
 *  - APP role (DATABASE_URL, used by the running server): data access only. It is not the owner, so it cannot ALTER/DROP tables,
 *    DISABLE or DROP triggers, TRUNCATE, create objects, or rewrite append-only history, even if the application were compromised.
 * Run `npm run db:grants` (as the owner) after every `prisma migrate deploy`.
 */
export const ROLE_RE = /^[a-z_][a-z0-9_]{0,40}$/;

interface Queryable { query: (sql: string) => Promise<{ rows: Record<string, unknown>[] }> }

const q = (id: string) => `"${id.replaceAll('"', '""')}"`;

/** Append-only / immutable tables: the app role may read and insert but never update or delete. */
const INSERT_ONLY = ["AuditEvent", "JournalLine", "TaskEvent", "ProgressHistory", "StockMovement", "SiteUpdate"];
/** Never deleted by the app (status changes only). */
const NO_DELETE = ["JournalEntry", "ReversalRequest", "Document", "Company", "Quotation", "Material"];

export function grantStatements(role: string, database: string): string[] {
  if (!ROLE_RE.test(role)) throw new Error("App role name must be lowercase letters, digits or underscore");
  const r = q(role);
  return [
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${r}`,
    `REVOKE CREATE ON SCHEMA public FROM PUBLIC`,
    // No temp tables: they would sit first on the search path in front of the tables the integrity triggers read.
    `REVOKE TEMPORARY ON DATABASE ${q(database)} FROM PUBLIC`,
    `REVOKE TEMPORARY ON DATABASE ${q(database)} FROM ${r}`,
    `GRANT CONNECT ON DATABASE ${q(database)} TO ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r}`,
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`,
    `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "_prisma_migrations" FROM ${r}`,
    ...INSERT_ONLY.map((t) => `REVOKE UPDATE, DELETE, TRUNCATE ON ${q(t)} FROM ${r}`),
    ...NO_DELETE.map((t) => `REVOKE DELETE, TRUNCATE ON ${q(t)} FROM ${r}`),
  ];
}

/** Applies the grants in one transaction. `client` must be connected as the OWNER (or a superuser). */
export async function applyGrants(client: Queryable, role: string): Promise<void> {
  const db = String((await client.query("SELECT current_database() AS d")).rows[0]?.d ?? "");
  const exists = (await client.query(`SELECT 1 FROM pg_roles WHERE rolname = '${role.replaceAll("'", "''")}'`)).rows.length > 0;
  if (!ROLE_RE.test(role) || !exists) throw new Error(`Database role "${role}" does not exist. Create it first (see docs/database-roles.md).`);
  const stmts = grantStatements(role, db);
  await client.query("BEGIN");
  try {
    for (const s of stmts) await client.query(s);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}

/** For the admin Database page: is the running server connected as an owner/superuser (too powerful)? */
export async function dbPrivilegeStatus(client: { $queryRaw: <T>(q: TemplateStringsArray) => Promise<T> }) {
  const rows = await client.$queryRaw<{ user: string; superuser: boolean; owner: boolean }[]>`
    SELECT current_user AS "user", r.rolsuper AS superuser, (c.relowner = r.oid) AS owner
    FROM pg_roles r, pg_class c
    WHERE r.rolname = current_user AND c.relname = 'JournalEntry' AND c.relnamespace = 'public'::regnamespace`;
  const row = rows[0];
  return { user: row?.user ?? "?", leastPrivilege: Boolean(row) && !row?.superuser && !row?.owner };
}