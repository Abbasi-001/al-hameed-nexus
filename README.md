<p align="center"><img src="public/brand/logo.png" alt="Al-Hameed Construction" width="320"></p>

# Al-Hameed Nexus — Construction ERP

A private, self-hosted management system for Al-Hameed Construction: clients, leads and quotations, projects, finance (double-entry), inventory, employees and site reporting, documents, reports, encrypted backups and an optional AI assistant. It runs on **one Windows office computer** (Node.js + PostgreSQL); the browser never talks to the database.

**Status: release candidate 0.10.0 — not yet declared complete.** Everything listed below is built and covered by automated tests (30 test files, 277 tests) and was exercised in a browser against a development database. What is **not** verified, and what is still to build, is listed honestly in [docs/roadmap.md](docs/roadmap.md) and [RELEASE_NOTES.md](RELEASE_NOTES.md).

> A private GitHub repository only stores the source code. It is **not** a running application: there is no live URL until you install and host it yourself (see below).

## What it does
| Area | Highlights |
|---|---|
| Access | First-run setup (one-time Super Admin), email or username sign-in, optional two-step code, password change/reset, lockout, sessions, deny-by-default roles (Super Admin / Employee), per-employee permission grants, employee invitations and self-registration with admin approval, audit log |
| Sales | Client Hunter (import prospect lists with duplicate check), clients, leads (pipeline, notes), quotations (priced on the server, frozen once sent, convert accepted quotation to a project) |
| Projects | Tabbed workspace (overview, tasks, materials issued, labour hours, finance, files and photos, site activity), team assignments, milestones with derived progress, budget vs actual from the ledger |
| Finance | Double-entry ledger with exact decimals, approvals (maker ≠ checker), reversals that need approval, closed periods, idempotent entry, reports (P&L, cash flow, trial balance, project profitability, receivables) exported as CSV, Excel and PDF |
| Stock | Materials, append-only stock ledger (receive / issue to project / adjust), low-stock flag, never below zero |
| People | Employees, tasks (with comments and attachments), daily worksheets with approval, employee portal that shows only the employee's own work |
| Documents | Private file library and photo gallery (type- and content-checked, integrity-verified downloads) |
| Operations | Encrypted full backups (database + files) with verify and restore, scheduled via Windows Task Scheduler, database health page, least-privilege database roles |
| AI (optional) | Bring-your-own provider and key (Gemini, OpenAI, Claude, or any OpenAI-compatible endpoint such as xAI Grok or NVIDIA), AI Assistant that answers questions from a privacy-limited summary of your figures. **The ERP works completely without AI.** |

## Install on the office Windows computer
Full steps: [docs/windows-installation.md](docs/windows-installation.md).
```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -DbPassword "<strong password>" -PgAdminPassword "<postgres password>" -DataDir "D:\AlHamidNexusData"
scripts\start.ps1 -Port 3000
```
Prerequisites: Node.js 22+, PostgreSQL 16+. The installer generates all secrets locally; nothing secret is in this repository or in the ZIP. **The installer has not yet been run on a clean machine** (see roadmap).

## First run (after you install)
1. Open `http://localhost:3000`. The very first visit shows the **Setup screen**: enter the one-time **setup key** (printed by the installer and stored as `NEXUS_SETUP_TOKEN` in your local `.env`) and create **your own** Super Admin profile and password. There is no default admin account or password, and first-admin creation is permanently closed afterwards.
2. Follow the onboarding checklist (company profile and logo, employees, projects).
3. **Optional — AI:** sign in → **AI providers** → choose a provider, type your own API key and model. The key is encrypted on the server and never shown again; then use **AI Assistant**. See [docs/ai-setup.md](docs/ai-setup.md). Never paste API keys into chats, tickets or the repository.
4. Set up the daily backup (`scripts\schedule-backup.ps1`) and copy `.env` to an offline place.

## Developer quick start
```powershell
npm install
npm run devdb            # local real PostgreSQL in .devdata (separate terminal)
copy .env.example .env   # set DATABASE_URL and the two secrets
npm run db:migrate
npm run dev              # http://localhost:3000
```
Checks: `npm run e2e` (builds, starts an isolated PostgreSQL + production server and drives Microsoft Edge with Playwright; set `E2E_CHANNEL=chrome` elsewhere) · `npm test` (starts its own throw-away PostgreSQL) · `npm run typecheck` · `npm run lint` · `npm run build` · `scripts\verify.ps1` runs them together.

## Documentation
[Windows installation & upgrades](docs/windows-installation.md) · [Architecture](docs/architecture.md) · [Security](docs/security.md) · [Database roles](docs/database-roles.md) · [Backup & restore](docs/backup-restore.md) · [Email & two-step sign-in](docs/email-and-2fa.md) · [AI setup](docs/ai-setup.md) · [Branding](docs/branding.md) · [Roadmap & honest status](docs/roadmap.md) · [QA report](docs/QA_REPORT.md) · [Release notes](RELEASE_NOTES.md)

## Never commit
`.env`, `.env.migrate`, API keys, the encryption key, database files, backups, uploaded files, client data. All are in `.gitignore`. Use a **private** repository.