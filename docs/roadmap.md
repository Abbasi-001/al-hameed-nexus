# Roadmap and honest status

Legend: ✅ built, tested and checked in a browser · 🟡 partly built or not fully verified · ⬜ not built

Measured completion (rules and itemised checklist in [QA_REPORT.md](QA_REPORT.md)): about **89 %**. The project is **not complete**; the final ZIP and GitHub repository are only produced when it genuinely is.

| Area | Status |
|---|---|
| Setup, sign-in, sessions, lockout, password change/reset, optional two-step code, audit log + viewer | ✅ (email delivery of codes/resets: 🟡 unverified without an SMTP account) |
| Roles, per-employee grants, invitations, self-registration with approval, onboarding | ✅ |
| Clients, leads, quotations (convert to project) | ✅ |
| Projects, assignments, milestones and progress, tasks/worksheets/comments/attachments, notifications | ✅ |
| Project workspace tabs (Overview, Tasks, Materials, Labour, Finance, Files & photos, Site activity) | ✅ tabs shown per permission; materials = quantities issued, labour = hours (no pay rates); no video tab or timeline chart |
| Finance: double entry, approvals, reversal approval, closed periods, idempotency, employee accountant entries | ✅ |
| Reports and exports: P&L, cash flow, trial balance, project profitability, receivables as CSV / Excel / PDF | ✅ (PDF prints non-Latin text such as Urdu as "?"; CSV and Excel keep it) |
| Inventory and stock ledger | ✅ (no costing/valuation, no ledger posting of purchases, by design) |
| Site activity feed | ✅ (text only; photos go through project files) |
| Documents and gallery | ✅ |
| Encrypted backups, verify, restore, scheduled task | ✅ (restore drill on real hardware not done) |
| Database roles, integrity triggers, nonce CSP, SSRF guard | ✅ |
| AI providers (encrypted keys, OpenAI-compatible endpoints) and AI Assistant | 🟡 built and tested with fakes and a local mock; **never answered by a real provider** (needs your own key) |
| Client Hunter: import a prospect list (CSV/paste), duplicate check against clients, leads and the list itself, completeness score, create new leads | ✅ import-and-dedupe only. NEXUS does **not** search the internet or contact anyone; automatic discovery (e.g. a places/search API) would need your own API key and a terms/privacy review ⬜ |
| Email integration beyond sign-in mail (sending quotations/reports to clients) | ⬜ (needs your SMTP account) |
| Mobile/PWA and accessibility | 🟡 installable manifest, offline fallback page (service worker caches no business data), skip link, landmarks, labelled search fields, table header scope, Escape closes the phone menu, link colours raised to WCAG AA contrast; **not** tested on real phones, with a screen reader, or by a full WCAG audit tool; service worker registration not verified in a real browser |
| Automated browser (Playwright) end-to-end tests | 🟡 34 tests in `e2e/` (setup, sign-in/out, client → project → milestone, Client Hunter, report downloads, keyboard/phone, second admin invitation, finance maker-checker approval + reversal, employee registration/approval/portal isolation/site update). Not covered: inventory, tasks/worksheets, documents upload, backups, AI, quotations. Runs on Edge/Chrome only, not in CI |
| Clean-machine install of `scripts\install.ps1` | ⬜ needs a spare Windows PC |
| Payroll, attendance/GPS, bank reconciliation, supplier sub-ledger, per-record document sharing rules, native installer | ⬜ not planned for this release |

## Known limitations
- `scripts\install.ps1` has **not** been run on a clean Windows machine yet; the server is started by script, not installed as a Windows service.
- Automated browser tests cover only the flows listed above; other screens were verified by hand in a browser against a development database.
- A custom session layer is used instead of Auth.js (simpler to audit for this scope).
- The rate limiter is in memory (fine for one office server; resets on restart).
- Real email and real AI provider answers are unverified until you add your own SMTP account and API key.
- PDF export uses built-in Latin fonts only. For Urdu on paper use the browser's print of the on-screen report.
- Stock purchases are quantity-only and do not post to the ledger; record the payment in Finance.
- Milestone approval is done by Super Admins only.
- Dependency advisories remain in the Prisma CLI toolchain (build time only); see [security.md](security.md).