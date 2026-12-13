# Release notes

## 0.10.0 — release candidate (2026-12-13)
First documented release. Not declared complete: see "Not verified" and [docs/roadmap.md](docs/roadmap.md).

### Included
- **Access and security:** one-time first-run setup with a setup key, email/username sign-in, optional two-step email code, password change/reset, lockout, hashed server sessions, deny-by-default roles, per-employee grants, invitations and self-registration with approval, audit log and viewer, nonce-based Content-Security-Policy, least-privilege database roles with integrity triggers, SSRF-guarded outbound calls.
- **Sales:** Client Hunter (import a prospect list, duplicate check, create leads), clients, leads, quotations priced on the server (exact decimals), frozen once sent, convertible to projects.
- **Projects and people:** a tabbed project workspace (overview, tasks, materials issued, labour hours, ledger entries, files and photos, site activity; each tab only for roles allowed to see that data), projects with assignments and milestone-derived progress, tasks, daily worksheets, notifications, employee portal showing only the employee's own work, site activity feed, attendance (Present / Absent / Leave with admin approval, 2+ months of history, CSV) and a salary-paid tick with employee notification (no amounts stored).
- **Finance:** double-entry ledger, maker-checker approvals, approval-gated reversals, closed periods, idempotent entries, project budget vs actual, five reports exported as CSV, Excel and PDF.
- **Inventory:** materials and an append-only stock ledger that can never go below zero.
- **Documents:** private library and gallery with content checks and integrity verification.
- **Mobile/accessibility:** installable web app (manifest, offline notice page; the service worker never stores business data), skip-to-content link, labelled landmarks and search fields, table header scope, keyboard Escape for the phone menu, AA-contrast link colours.
- **Operations:** encrypted full backups and restore, Windows scheduled backup, database health page, Windows install/start scripts.
- **AI (optional):** provider manager with encrypted keys including OpenAI-compatible endpoints, and a read-only AI Assistant working from a privacy-limited summary.

### Install and upgrade
Fresh install: [docs/windows-installation.md](docs/windows-installation.md). Upgrading from an earlier development build: back up, replace files, `npm ci`, `npm run db:migrate`, **`npm run db:grants`**, `npm run build`. Migrations are forward-only; existing migration names were not changed.

### Not verified (honest list)
- The installer on a clean Windows machine, and a restore drill on real hardware.
- Real email delivery (no SMTP account was available).
- Real AI answers from a real provider (no key was supplied; the key must be entered by the owner after install).
- Generated Excel/PDF files were checked by reading their contents, not opened in Excel or a PDF viewer.
- Automated browser tests (`npm run e2e`, 21 tests) cover setup, sign-in, projects, Client Hunter, exports, keyboard/phone basics, finance approval and reversal, and employee isolation; inventory, tasks, uploads, backups, quotations and AI are not covered. Accessibility was checked with an in-house DOM script and by hand, not with a screen reader or an external WCAG tool; the installable app / offline page could not be verified in the Claude desktop browser pane (it refused to register the service worker), so test "Add to Home screen" and offline once on a real phone.

### Known limits
PDF export prints Urdu/non-Latin text as "?" (CSV and Excel keep it). In-memory rate limits. Inventory does not post to the ledger. Advisories in the Prisma CLI toolchain (build-time) are deferred. No external penetration test.

### Not built in this release
Automatic prospect discovery from the internet (Client Hunter only imports lists you provide), email integration for sending documents to clients, payroll/attendance, bank reconciliation.

### Verification at release
30 test files / 277 tests pass against a real PostgreSQL; TypeScript, ESLint and the production build are clean. Details: [docs/QA_REPORT.md](docs/QA_REPORT.md).