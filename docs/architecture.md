# Architecture

```
OFFICE WINDOWS SERVER
 ├─ Next.js app (UI + API route handlers)   :3000
 ├─ PostgreSQL (localhost only)             :5432   <- never exposed to LAN/Internet
 ├─ Private file storage  (NEXUS_STORAGE_DIR, outside the web root)
 └─ Backups               (NEXUS_BACKUP_DIR, separate from the database folder)
Browsers / phone PWA ──HTTPS or LAN──> Next.js only
Next.js ──HTTPS, only if an AI provider is configured──> the provider you chose
```
The browser never talks to PostgreSQL. All access goes through server code. The only outbound internet traffic is AI calls (when you configure a provider) and email (when you configure SMTP).

## Layers (src/)
| Folder | Responsibility |
|---|---|
| `app/` | Routes, pages and API route handlers (thin; no business rules) |
| `components/` | Reusable UI and client forms (design tokens in `app/globals.css`) |
| `server/` | Business services, one module per area: `setup`, `auth`, `invitations`, `registrations`, `reversals`, `employees`, `tasks`, `employee-access`, `clients`, `leads`, `quotations`, `projects`, `ledger`, `finance`, `reports`, `inventory`, `site-updates`, `documents`, `backup`, `ai-providers`, `assistant`, `notifications`, `http` (request helpers) |
| `lib/` | Pure building blocks: `crypto`, `password`, `money`, `quote-math`, `rbac`, `audit`, `ratelimit`, `safe-fetch`, `csp`, `csv`, `xlsx`, `pdf-table`, `mail`, `db` |
| `proxy.ts` | Per-request nonce Content-Security-Policy |
| `prisma/` | `schema.prisma` and SQL migrations (including the integrity triggers and constraints) |
| `scripts/` | Windows installer/start/backup scripts, database grants, dev helpers |
| `tests/` | Vitest suites that run against a real throw-away PostgreSQL |

Rules that hold everywhere:
- Services take the database client as a parameter (default: the shared client), so they are testable without Next.js.
- Every state-changing API route goes through `mutation()` (`server/http.ts`): same-origin check, signed-in user, `mustChangePassword` gate, input validation (Zod) and error mapping. Every service re-checks permission with `assertCan()`; the UI hiding a button is never the control.
- Important rules are enforced **twice**: in the service and in the database (CHECK constraints and triggers), so a bug or direct SQL cannot silently break them.

## Data model highlights
- `Installation` singleton: compare-and-set `initialized false→true` makes first-admin creation atomic.
- Ledger: `JournalEntry`/`JournalLine`, double entry, `Decimal(18,2)`, unique `idempotencyKey`, reversals link via `reversesId` and need approval (`ReversalRequest`); posted lines are immutable, entries must balance, closed periods refuse new entries (all triggers).
- `AuditEvent`, `ProgressHistory`, `TaskEvent`, `StockMovement`, `SiteUpdate`: append-only (UPDATE/DELETE/TRUNCATE refused by trigger; the application's database role has INSERT/SELECT only).
- Sales: `Lead`, `LeadNote`, `Quotation`, `QuotationItem` (a sent quotation is frozen; status moves forward only; no deletes), `Project.quotation` link.
- Stock: `Material` and signed `StockMovement.delta` in thousandths; a trigger locks the material row and refuses negative stock under concurrency.
- Secrets: `AiProvider.encryptedKey` (database rejects non-ciphertext), `Session` stores only an HMAC of the token.
- Counters (`nextCode`) give sequential IDs: CL clients, PR projects, EMP employees, LD leads, QT quotations, MT materials.

## Money rule
In memory money is `bigint` paisa (`lib/money.ts`); quotation maths uses exact integer half-up arithmetic (`lib/quote-math.ts`); quantities are integer thousandths; in the database money is `Decimal(18,2)`. Reports and exports carry amounts as decimal strings. No floating point is used for stored or reported money.

## Reports and exports
`server/reports.ts` builds each report once as plain tabular data (`reportTable`); CSV, Excel (`lib/xlsx.ts`, hand-written writer on `fflate`) and PDF (`lib/pdf-table.ts`, `pdfkit`) are rendered from that single source, so the formats cannot disagree. Excel cells are text or numbers, never formulas.

## AI
`server/ai-providers.ts` is the only code that talks to AI providers (encrypted key, DNS-pinned public-address-only transport, daily limit, metadata-only usage). `server/assistant.ts` builds a read-only, privacy-limited snapshot and asks through that single entry point. See [ai-setup.md](ai-setup.md).

## Database roles
The running server uses a least-privilege role; migrations and restore use the owner role from `.env.migrate`. See [database-roles.md](database-roles.md).