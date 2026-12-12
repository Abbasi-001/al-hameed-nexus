# Security design

## Threat model (summary)
| Surface | Risk | Mitigation (implemented) |
|---|---|---|
| Setup | A visitor claims the admin account | One-shot atomic compare-and-set; one-time setup key from the installer; 409 forever after; no default account |
| Sign-in | Brute force, enumeration, timing | Per-IP and per-user rate limits, progressive lockout, identical errors, dummy-hash timing equalisation, Argon2id; optional two-step email code (can be required by policy) |
| Sessions | Hijack, fixation, DB theft | 256-bit random token, only an HMAC stored, HttpOnly + SameSite=Strict (+Secure over HTTPS), 12 h absolute / 2 h idle, revocation, forced password change gate |
| State-changing requests | CSRF | Origin must equal host + SameSite=Strict; API responses carry a locked-down CSP |
| Authorization | Broken access control | Deny-by-default `assertCan()` in every service; employees never receive money, client or admin data; per-employee grants come from a short whitelist; employee data is filtered by ownership/assignment in the query |
| Finance | Duplicate payment, tampering, self-approval | Idempotency keys with payload integrity, balanced-entry and immutability triggers, maker ≠ checker, reversal requires approval, closed periods, append-only audit |
| Stock and other ledgers | Edit history, negative stock | Append-only tables (trigger + role grants); stock never below zero even under concurrent requests |
| Secrets | Key leakage | AES-256-GCM, key only in `.env`, rotation, masked display, scrubbing of secrets from errors/audit, database rejects plaintext AI keys |
| Outbound requests | SSRF through AI provider URLs | Public addresses only, DNS pinned per request, no redirects, private hosts only with an explicit env flag |
| Uploads/downloads | Malicious or swapped files | Type allow-list with content check, size limit, private storage outside the web root, SHA-256 verified on download, soft delete |
| Browser | XSS, clickjacking | Per-request nonce CSP (no `unsafe-inline` for scripts), X-Frame-Options DENY, nosniff, React text rendering only (no raw HTML), spreadsheet-injection-safe CSV and Excel |
| Database | Compromised app role | App role cannot alter tables or disable triggers; owner login lives in a file the server never loads |
| Backups | Theft of a backup file | AES-256-GCM encryption, per-item SHA-256 manifest, restore only into an empty database |
| AI | Data leakage, prompt injection | Super Admin only, read-only assistant with no tools, privacy-limited summary shown to the user after every question, answers rendered as plain text, rate limits, key never in logs |

## Known gaps and accepted risks
- JSON requests are capped at 1 MB (streamed, refused with 413 before buffering); file uploads have their own 25 MB cap.
- The rate limiter and the assistant's one-question-at-a-time guard are in memory: fine for one server process, reset on restart, not shared across several servers.
- Prefetch requests are not covered by the page CSP (accepted; no script runs from them).
- Email delivery of sign-in codes and resets is untested without a real SMTP account; until it is configured, two-step by email cannot be used.
- No malware scanning of uploads (type and content checks only).
- `npm audit` reports advisories in the Prisma CLI toolchain (build-time package `effect`); fixing means downgrading Prisma, deferred.
- No external penetration test has been done; reviews were internal (automated reviewer passes recorded in [QA_REPORT.md](QA_REPORT.md)).
- The installer takes the database password as a command-line argument (visible in shell history); clear your history after installing.

## Operational rules
- Back up `.env` (especially `NEXUS_ENCRYPTION_KEY`) **offline**. Losing it makes encrypted data and backups unrecoverable; leaking it exposes them.
- Never expose port 5432. Open only the app port, only to the office network, and use HTTPS before anything beyond the LAN.
- Use Windows disk encryption (BitLocker) on the server.
- Re-run `npm run db:grants` after every migration.
- Never paste API keys, `.env` content or the setup key into chats or issue trackers; rotate any key that was.