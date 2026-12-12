# Database roles (least privilege)

Al-Hameed Nexus uses two PostgreSQL roles:

| Role | Used for | Powers |
|---|---|---|
| owner (e.g. `nexus`) | `prisma migrate deploy`, `npm run db:grants`, backup restore | owns the tables |
| app (e.g. `nexus_app`) | the running web server (`DATABASE_URL`) | read/insert/update/delete of data only |

The app role is **not the owner**, so even if the web application were compromised it cannot `ALTER`/`DROP`/`TRUNCATE` tables, create objects, or `DISABLE`/`DROP` the integrity triggers (closed periods, immutable ledger and audit log, reversal approval). On top of the triggers it has no UPDATE/DELETE on `AuditEvent`, `JournalLine`, `TaskEvent`, and no DELETE on `JournalEntry`/`ReversalRequest`. It can only read `_prisma_migrations`. Temp tables are revoked and every integrity trigger function pins `search_path`, so a session cannot shadow the tables the triggers read; the `Company` row (closed-period boundary) cannot be deleted or re-keyed.

## Setup
`scripts\install.ps1` does everything: creates both roles, writes `DATABASE_URL` (app role) to `.env` and the OWNER url (`MIGRATION_DATABASE_URL`) to a SEPARATE `.env.migrate` that the web server never loads, then runs `npm run db:migrate` and `npm run db:grants`. Never put the owner URL in `.env`. Manually:
```powershell
# as a PostgreSQL admin, once
CREATE ROLE nexus_app LOGIN PASSWORD '<strong password>' NOSUPERUSER NOCREATEDB NOCREATEROLE;
# DATABASE_URL (app role) in .env; MIGRATION_DATABASE_URL (owner) in .env.migrate; then after EVERY migration:
npm run db:migrate
npm run db:grants
```
Run `npm run db:grants` again after each upgrade that adds migrations (new tables have no app access until then).

## Checking
Admin > Database shows a warning if the server is connected as a superuser or table owner. A single-URL setup (no `MIGRATION_DATABASE_URL`) still works but is not least-privilege.
Verified by `tests/db-roles.test.ts` (the app runs real ledger/reversal flows as the restricted role and is refused DDL, trigger changes, TRUNCATE and history rewrites).

Limits: a PostgreSQL superuser or the owner can still change anything; protect those credentials and keep `.env` private.

## Outbound requests (SSRF)
All server-side calls to AI providers go through `src/lib/safe-fetch.ts`: https only, port 443, every resolved address must be public, the socket connects to the exact address that was checked (DNS-rebinding safe), no redirects, size and time caps. Private hosts (e.g. local Ollama) need `NEXUS_AI_ALLOW_PRIVATE=true` on the server.