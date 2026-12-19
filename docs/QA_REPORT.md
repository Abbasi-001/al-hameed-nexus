# QA report - Al-Hameed Nexus v0.8.0 (2026-12-12)

Honest status. "Verified" means it was actually run; nothing here is assumed.

## Automated checks (last full run)
| Check | Result |
|---|---|
| TypeScript strict (`tsc --noEmit`) | clean |
| ESLint | 0 errors |
| Vitest, real embedded PostgreSQL 18 | 12 files, 116 tests pass (v0.8.0 verify-10). setup-auth now uses its own fresh database, so test-file order no longer matters |

Test areas: setup/auth, ledger integrity (append-only, balanced entries, idempotency), finance (maker-checker, reports), CRM + projects (milestone-derived progress, history), employee portal (task/worksheet, own-data-only), documents (content detection, SHA-256, soft delete), backups (encryption, tamper, restore drill into a fresh DB), AI providers (key encryption, SSRF guard, no key leaks), crypto.

## Phase 2 brief (Onboarding, CRM, Projects) - requirement by requirement
| # | Requirement | Status |
|---|---|---|
| 1 | Company onboarding + profile + logo | Done, tested, seen live (setup -> onboarding) |
| 2 | Employee creation/management | Done, tested |
| 3 | CRM: profiles, contacts, communication history | Done, tested, seen live (Urdu name saved). Contracts = documents with category CONTRACT linked to a client (no separate contract entity) |
| 4 | Projects linked to clients | Done, tested |
| 5 | Budgets, deadlines, site location, employee assignments | Done (v0.7.1: Team section, assign/remove with history, tested) |
| 6 | Milestones, progress derived from completed milestones | Done, tested (append-only progress history) |
| 7 | Secure document relationships + RBAC | Done (documents link to project/client/finance entry; admin-only) |
| 8 | Migrations + validation | Done; migrations applied from scratch on test DBs and on a separate dev DB |
| 9 | Unit/integration/authorization tests | Done (see above) |
| 10 | Responsive white-and-orange UI | Built; only checked at one desktop width, mobile not reviewed |

## Seen live in a browser (dev server)
Setup, onboarding, every dashboard page renders, backup create + verify, AI provider add + test (real Google API rejected the dummy key, key never shown), client create (Urdu), finance entry (balanced), self-approval warning.
Bugs found by this and fixed: Windows paths in `.env` need single quotes; stale "Phase N" texts; rolled-back migrations shown as pending.

## Direction change (v0.9.0): two portals only
Admin Panel (up to 2 Super Admins) + Employee Panel. The external client portal built in v0.8.0 is **retired** (UI, invite route, portal page removed; its service code/tests stay dormant, DB columns kept so no data is lost). Its QA table below is historical.

## Employee self-registration live QA (2026-12-12, dev server, real browser session)
| Case | Result |
|---|---|
| Register with role=SUPER_ADMIN in body -> account is EMPLOYEE / PENDING_APPROVAL | PASSED (also automated) |
| Duplicate username/email rejected; weak/mismatched password rejected; 5/hour/IP rate limit | PASSED (automated) |
| Pending user login with correct password -> status screen, no session; wrong password -> generic "Invalid credentials" | PASSED |
| Admin notified (banner + approvals page); approve -> employee signs in -> /portal | PASSED |
| Invalid decision 400; employee calling approve/reject 403; employee opening /dashboard/approvals redirected | PASSED |
| Registration form + status screens visual/mobile review | UNTESTED (rendered, not screenshot-reviewed) |
| Reject and deactivate screens in browser | automated only |

Known gaps vs the new brief: per-employee permission editing UI, announcements, task comments/attachments/priorities UI, leads/quotations, site activity, inventory, reports (PDF/CSV), Client Hunter, AI assistant, email, settings page, audit-log viewer, deployment. Duplicate registration returns HTTP 401 (should be 409); registration reveals whether a username/email exists (accepted trade-off, rate limited).

## Task workflow live QA (v0.9.1, 2026-12-12, real browser session)
Admin creates task (priority, deadline) -> employee reports progress, comments, attaches a file -> full history visible. 4 new automated tests (14 files / 126 tests).
| Case | Result |
|---|---|
| Employee progress report auto-moves TODO -> IN_PROGRESS; DONE forces 100%; DB CHECK 0-100 | PASSED |
| History is append-only (UPDATE/DELETE blocked by trigger, tested with direct SQL) | PASSED |
| Another employee: task page 404, comment/progress/attach/download all NOT_FOUND | PASSED (automated); invented id 404 in browser |
| Employee editing priority/deadline = 403; admin page redirects employee | PASSED |
| Attachment download re-checks SHA-256 and only via its own task | PASSED (automated) |
| Admin task page visual check, reopen button, desktop/tablet layout | UNTESTED (employee page seen at phone width only) |
| Dedicated "approve/reject submission" for tasks | NOT BUILT: admin can reopen a task; worksheets keep their approve/return flow |

## Permissions + assigned projects live QA (v0.9.2, 2026-12-12, real browser session)
15 files / 132 tests.
| Case | Result |
|---|---|
| Admin employee page (/dashboard/employees/[id]): profile, status, permission checkbox, assigned projects | PASSED (rendered, API driven) |
| Grant outside the whitelist (finance.approve, users.manage) | PASSED: 403 |
| Employee changing their own grants | PASSED: 403 |
| Upload to assigned project without grant 403; with grant 200; revoke is effective immediately (live DB lookup) | PASSED |
| Upload to an UNASSIGNED project with the grant | PASSED: 404 |
| Employee "My projects": only assigned, progress + milestones, no money text | PASSED |
| Worksheet project must be assigned (found and fixed: form previously listed ALL projects) | FIXED + regression test |
| Employee opens a colleague's uploaded file; file after unassignment | PASSED: 404 (automated) |
| Permission change audited with before/after | PASSED (automated) |
| Visual review of the employee detail page and checkbox click path | UNTESTED (API driven) |

Limits: only ONE grantable permission exists so far (documents.upload.project). Finance entry for the Accountant, cost-estimate access etc. need their own employee-side screens and are NOT built. Employees see project info but not documents uploaded by admins.

## Client portal live QA (HISTORICAL, retired in v0.9.0) (2026-12-12, dev server, real browser, logged in as a CLIENT)
| Case | Result |
|---|---|
| Admin creates client + one-time portal invitation; client accepts; sees own projects, dates, progress, milestones | PASSED |
| Own shared document downloads (200); another client's documents (shared or not) and invented IDs all 404 | PASSED |
| Client calling share / delete / create-project / invite APIs | PASSED (403 each) |
| Client opening /dashboard, /clients, /finance, /projects/... | PASSED (redirected to /portal) |
| No contract value, budget, manager name or money text in portal HTML | PASSED |
| Mobile layout (375 px) | PASSED |
| Admin shares a document via API (PATCH shared=true) -> client downloads it (200); a private document of the same project stays 404 for the client; client PATCH unshare = 403 | PASSED (second independent run) |
| Admin documents page shows "Share with client" / "Unshare" buttons | PASSED (rendered; click path covered by automated tests) |
| Dev DB migrations 20261212170000/180000 applied on an existing dev DB with data | PASSED |
| Tablet layout, session expiry | UNTESTED |

## Employee portal live QA (2026-12-12, dev server, real browser)
| Case | Result |
|---|---|
| Admin creates employee, invitation link (72 h, shown once) | PASSED |
| Invalid / tampered token | PASSED (generic "invalid or expired") |
| Weak password on accept | PASSED (rejected; message is raw validator text, UX polish pending) |
| Valid invitation -> account -> logged in -> portal | PASSED |
| Reused invitation | PASSED (rejected) |
| Expired invitation | PASSED in automated test only (cannot change clock in browser) |
| Employee opens admin pages (12 routes) | PASSED (all redirect to /portal) |
| Employee calls admin APIs (backups, finance, AI, employees, projects, clients, reports, documents, approve, review) | PASSED (403) |
| Unauthenticated API / page access after sign-out | PASSED (401 / redirect to /login) |
| Task: assigned by admin, started by employee, shown "In progress" to admin | PASSED |
| Worksheet: invalid hours (25, -1, abc), short text, >2000 chars, future date, >7 days old | PASSED (rejected with clear message) |
| Worksheet same day twice | PASSED (replaces) |
| Worksheet payload tries status=APPROVED / other employeeId | PASSED (ignored) |
| XSS text in worksheet | PASSED (rendered as plain text in portal and admin) |
| CSRF (foreign Origin) | PASSED (400) |
| Clickjacking (iframe) | PASSED (blocked) |
| Mobile layout (375 px), 8 admin pages, no horizontal overflow | PASSED after fix |
| Admin approve/return worksheet button | NOT RUN in browser (the pane blocks confirm dialogs); covered by automated tests |
| Employee A vs B (IDOR) in browser | NOT RUN (only one employee created); covered by automated regression tests |
| Attachments on worksheets | NOT SUPPORTED yet |
| Session expiry by time | UNTESTED in browser |

Bugs found and fixed: (1) no navigation at all on phones - added menu drawer; (2) `approveEntry` looked up the entry before checking permission (existence oracle) - authorization now first. Regression tests: tests/qa-regression.test.ts.

## Not verified
- Employee invitation link, portal login, task/worksheet flows in a browser.
- Document upload in a browser.
- Fresh-machine install (`install.ps1`), `npm ci` from the zip.
- Mobile layouts, accessibility audit, load/performance tests, Playwright E2E.
- Any real AI provider success path (only the error path was seen).
- Accounting logic had no independent (Opus) review.

## Known gaps
Contracts as entities, MFA/password reset, per-client payments/outstanding, attendance/payroll, inventory, client portal, AI assistant, off-site backup copy.

## Security audit (ECC security-reviewer x3 + typescript/react/database reviewers) - v0.9.3
Fixed and covered by tests/audit-fixes.test.ts (verify-16: 16 files / 138 tests, tsc + eslint clean):
- /dashboard home: page now calls requireUser("dashboard.view") and dashboardData() asserts the permission itself (layout is no longer the only gate).
- Employee status: Zod enum, single transaction, pending/rejected registrations can no longer be activated through the status switch.
- Employee can no longer reopen a DONE task (admin only).
- Lockout: an expired lock starts a fresh batch (no permanent re-lock by one guess); flat 15 min per batch.
- X-Forwarded-For is ignored unless NEXUS_TRUST_PROXY=true (prevents rate-limit bypass and forged audit IPs).
- Session cookie Secure in production unless NEXUS_HTTPS=false; Origin "null"/malformed -> 403 instead of 500.
- Upload bodies over 26 MB are refused before parsing (4 upload routes); file names lose control/bidi characters.
- Unique-constraint races now return 409 (e.g. concurrent reversal) instead of 500.
- Two-admin cap: advisory lock on invite + accept. Company self-approval limit changes audited with old/new values.
Still OPEN (reported, not yet fixed): no setup token on /api/setup; DB role owns tables (two-role setup + TRUNCATE guards); reversal posts without a checker; login 423 reveals existing accounts; backup staging in %TEMP%; idempotency key payload check; closed-period lock; SSRF DNS resolution in AI provider URL; CSP unsafe-inline; no password change/reset route; UI: busy-state try/catch in action buttons, logo upload keyboard access, contrast (#f06422 on white 3.2:1, muted text), UTC-labelled times, missing aria-labels; DB: composite JournalEntry(status,date) index, FKs for ledger actor columns, extra CHECKs.

### Batch 2 (v0.9.4) - verify-17: 16 files / 141 tests, tsc + eslint clean
Fixed: setup key (NEXUS_SETUP_TOKEN, generated by install.ps1, timing-safe compare, rate-limited); migration 20261212220000_audit_hardening (TRUNCATE guards on JournalLine/JournalEntry/ProgressHistory/TaskEvent/Document, JournalEntry(status,date) + Invitation indexes); an entry cannot be reversed by the user who created it; action/reason buttons survive network failure (busy reset, role=alert); logo upload keyboard-accessible, errors in red, 2 MB client check; white-on-orange fills use accent-ink (>=5:1), muted text darkened (#5f6670); times show explicit PKT; finance filters have aria-labels.
Reviewer claims checked and found WRONG (already present): range CHECKs on Project/Worksheet/Milestone/Document, single-default AI provider index.
Still OPEN: two DB roles (owner vs app) - installer still uses one owner role, so a stolen DATABASE_URL can still disable triggers; reversal is "different user" not a full pending->approve step; login 423 reveals existing accounts; backup staging in %TEMP%; SSRF DNS resolution; CSP unsafe-inline; no password change/reset route; remaining UI a11y (tablist semantics, mobile drawer Escape/focus, themed dialogs instead of prompt/confirm); ledger actor FKs; idempotency payload comparison; closed-period lock. Browser/dev-server not re-verified for this batch.

## Employee finance entry (v0.9.5) - verify-18: 17 files / 150 tests, tsc + eslint clean
Scope: grantable permission `finance.enter.own` (Accountant "Server"); portal page /portal/finance; API POST /api/my/finance; src/server/employee-finance.ts; ledger `createEntryAs` (auth-free core, admin `createEntry` unchanged); `recordQuickEntryAs`.
Behaviour (all covered by tests/employee-finance.test.ts, 8 tests):
- Only an EMPLOYEE with a LIVE grant AND an active employee record can submit/list; admins on this path, ungranted and revoked users are refused (revocation is immediate, no cache). The grant is whitelisted: finance.approve etc. cannot be granted.
- Every employee entry is PENDING_APPROVAL, createdById from the session; the employee cannot approve/reject/reverse; a different admin approves (maker-checker unchanged).
- Employee sees only own entries (no balances, accounts, approver, other users) and only projects CURRENTLY assigned and not cancelled; an unassigned, cancelled or non-existent project gives the same NOT_FOUND.
- Idempotency: replay by the same user returns the original (5 concurrent submits -> 1 row); another user's key is refused with no data leak (also closes the admin-side key-replay leak).
- Input: amount/kind/type/method/description/key validated; dates must be YYYY-MM-DD within the last 90 days and not in the future; 60 entries/hour/employee.
- UI bug found by code-reviewer and fixed: the form kept the same request id after a successful submit, so a second entry on the same page would have been silently dropped as a duplicate. Now the id rotates, the form resets and a notice is shown.
Reviews: ECC security-reviewer (no Critical/High; M1 = the UI bug above, M2 = date limits, both fixed; L1 deactivated record, L2 cancelled project fixed) and code-reviewer (fixed: LedgerError for missing project, extra tests).
NOT verified in a browser (dev server not restarted for this batch): the form double-submit fix and the page rendering are verified by code reading and typecheck only.
Remaining gaps / by design: employee can choose any entry type incl. transfers (approval protects the ledger; narrowing is a policy decision); own history keeps showing the project of an old entry after unassignment; rate limiter is in-memory; same-user idempotency key with a different payload still returns the original; no closed-period lock; Accountant cannot see balances/reports (admin decides); cost estimation is NOT part of this batch (a draft was parked outside the project).

## Browser verification of employee finance (v0.9.5) - local dev server, dev DB, test data only
Observed PASS (Browser pane, real UI unless noted "API"):
- Admin employee page: ticking "Record income/expense entries (Accountant)" + Save -> "Saved"; unticking + Save -> "Saved".
- Without grant: employee /portal has no Finance link; /portal/finance redirects away; API POST /api/my/finance -> 403.
- With grant: /portal/finance renders form + empty state; project selector lists ONLY the assigned active project (the assigned CANCELLED project and an unassigned project are absent).
- Entry 1 (UI): notice "Entry submitted for approval.", form reset, listed as "Pending approval".
- Entry 2 on the SAME page without reload: succeeded with a new TX number (request id rotation works); no silent drop.
- Reload: only the employee's own 2 entries shown.
- API as employee: unassigned / cancelled / non-existent project -> identical 404 "Not found".
- API as employee: approve/reject/reverse on 3 entries (own + others') -> 403 for all 9; /dashboard/finance not reachable.
- Second employee without grant: page redirected, POST 403, approve 403.
- Admin: approve of entry 1 (UI) -> Posted, decided by admin, journal lines shown; reject of entry 2 (API, with reason) -> 200; approving a rejected entry -> 400.
- After revoke (UI) a fresh login of that employee: link gone, page redirected, POST 403.
Not verified in the browser: revocation against an ALREADY-open employee session (one cookie jar in the pane; covered by the automated test since the grant is checked live); admin Reject/Reverse buttons via UI (reject done via API; the pane auto-cancels confirm() dialogs, so Approve needed a test-only confirm override); self-approval policy; mobile layout beyond the pane's narrow viewport.
Bugs found: none. No code changed, no version bump, no new zip.
Regression tests: employee-finance + audit-fixes + ledger = 3 files / 28 tests passed.

## Batch 3 (v0.9.6, in progress): ledger integrity - closed periods + idempotency payload check
- Closed-period lock: `Company.booksClosedThrough` (migration 20261212240000_closed_periods) + service guard (`assertPeriodOpen` in createEntryAs and approveEntry) + DB trigger backstop on JournalEntry (INSERT, and UPDATE of status to POSTED). `closeBooksThrough` (company.manage) is forward-only, refuses future dates and refuses while PENDING entries exist in the range; audited (`company.books_closed`). UI: "Close accounting period" card in the company onboarding step. Reversals are dated "today", so a closed-period posting can still be corrected.
- Idempotency: a replayed key with different description/date/project/total is now refused (STATE) instead of silently returning the old entry (service and race path).
- Tests: tests/closed-period.test.ts (3 tests). Full suite after change: 18 files / 153 tests passed; tsc and eslint clean.
- Process incident (no data lost): a PowerShell helper alias (`R` = Invoke-History) blanked 4 source files; they were restored byte-for-byte from the v0.9.5 zip (which had no later source changes) and the edits re-applied with the Edit tool.
- NOT verified in a browser: the new "Close accounting period" card. Reviewer result: see below once recorded.

## Completion checklist (measured) - 2026-12-12
Rule: D = implemented AND covered by automated tests (done = 1 point); P = partly built (0.5); N = not built (0). Every item has equal weight. **Overall: 17.5 of 37 points = 47.3%.** The project is NOT complete; no final ZIP/private repo yet. Blockers that cannot be closed here: clean-machine install (needs a spare Windows PC), live AI provider tests (need user's API keys), email sending (needs SMTP account), hosting.
- [D] Setup wizard, auth, lockout, sessions
- [D] RBAC deny-by-default + append-only audit log
- [D] Company profile / onboarding / logo
- [D] Employee invite, self-registration, approval
- [D] Per-employee permission grants
- [N] Audit log viewer (UI)
- [N] Password change / reset
- [D] CRM clients
- [N] Leads
- [N] Quotations
- [D] Projects + employee assignments
- [P] Project workspace tabs (materials, labour, timeline, photos...)
- [D] Tasks, worksheets, comments, attachments
- [N] Notifications
- [N] Site activity feed
- [D] Double-entry finance, approvals, reports
- [D] Employee accountant entry (finance.enter.own), browser-verified
- [N] Cost estimation
- [D] Closed-period lock (service+DB trigger, tests; not browser-verified)
- [D] Idempotency payload integrity
- [N] Reversal approval workflow (maker-checker on reversal)
- [N] Database role separation (app role cannot alter ledger/schema)
- [P] SSRF DNS-rebinding validation
- [N] CSP without unsafe-inline (nonce)
- [N] Inventory / materials
- [P] Reports: PDF/XLSX export (CSV only today)
- [D] Secure documents + gallery
- [D] Encrypted backup / verify / restore
- [D] AI Provider Manager
- [N] AI Assistant
- [N] Client Hunter
- [N] Email integration
- [P] Mobile/PWA + accessibility polish
- [N] Clean-machine install verified (needs spare Windows PC)
- [N] Automated browser E2E tests
- [P] Release docs: README, install guide, architecture, release notes
- [N] Final single ZIP + private repo Al-Hamid-Nexus

### Batch 3 reviewer result (security-reviewer, opus) and fixes
High fixed: lock covered only midnight of the closing day -> now the whole closing day (service, trigger, pending count) is locked; test with a time-of-day date added.
Medium fixed: concurrent closers could move the date back -> row lock (`FOR UPDATE`) + DB trigger refusing decrease/NULL (also vs raw SQL); close-then-count order so a racing insert cannot slip behind the count.
Low fixed: trigger errors now map to HTTP 400 (not 500).
Low NOT fixed (documented): idempotency replay check compares description/date/project/total only, not the account split; no money can be posted twice.
Verification: 18 files / 153 tests, tsc, eslint, `npm run build` clean; `npm ci --dry-run` ok. Migration 20261212240000 not yet applied to the dev database/browser (only to fresh test DBs).


## Batches 4-5 and branding (v0.9.6, in progress) - verify-19: 20 files / 170 tests, tsc + eslint + build clean

**Batch 4**: admin password reset (temporary password, forced change, sessions revoked), rate-limited `changePassword`, audit-log viewer (`audit.view`). Tests: `tests/password-audit.test.ts`.

**Batch 5**: email-verified login, per-account and company-policy (OFF/ADMINS/EMPLOYEES/ALL) email 2-step codes, forgot/reset password, email change (current password + code to the new address). Tests: `tests/email-2fa.test.ts` (12). Delivery code path tested with the in-memory mailer only; **real SMTP delivery is UNVERIFIED** (no credentials). See `docs/email-and-2fa.md`.

**Security review of batch 5 (security-reviewer, opus), each finding checked against source:**
- High - code brute force across challenges: FIXED (account-wide wrong-code counter locks 15 min after 5; resend no longer resets attempts; one live challenge per user). Test added.
- Medium - shared "local" IP made per-IP limits a global DoS: FIXED (generous flood caps; real limits per challenge/account/address). setTwoFactor rate-limited and failures audited: FIXED.
- Medium - admin lock-out if SMTP fails under policy ADMINS/ALL: FIXED with console break-glass `npm run auth:2fa-off` (audited).
- Low: password change/admin reset now close open reset/2FA challenges; forgot-password work for known addresses runs in the background (no timing oracle); notice mail when 2FA is turned off. NOT fixed: rate-limit store memory growth under key flooding (in-memory limiter, single server; noted).
- `npm audit --omit=dev`: 3 high via prisma -> effect (transitive in the Prisma CLI), pre-existing, not fixed.

**Branding**: app/company spelled Al-Hameed; display name Al-Hameed Nexus (login/setup/sidebar/titles/manifest/emails/README/scripts/docs). Official logo files copied unchanged to `public/brand/`; favicon/PWA/Apple-touch icons generated by proportional scaling only. Technical identifiers (DB name, data folders, package name, old migration/QA history) intentionally keep the old spelling (`docs/branding.md`).
Observed in the browser: logo renders at original aspect ratio (512x140 -> 246x67), manifest name and 3 icons served, title "Al-Hameed Nexus". Batches 3-5 pages other than the forgot-password page and the public endpoints (same reply for known/unknown email, bad token/code rejected) were NOT browser-verified; dev DB migrations 20261212240000-260000 were applied only via the dev server start.


## Batch 6 (v0.9.6, in progress): notifications + task workflow review - verify-20: 21 files / 174 tests, tsc + eslint + build clean
- Universal task workflow re-checked against the brief in source and tests: any ACTIVE employee can be assigned any custom task (title, description, optional project, priority, due date) regardless of job title; one task UI and one daily worksheet for all; progress/comments/attachments by the assignee; admin sees full append-only history, edits priority/deadline, reopens; employees see only their own tasks (other ids answer NOT_FOUND). No role-specific task programs and no cost-estimation feature exist in src or prisma (only a free-text example hint "Cost estimation" in the registration form's job-role field).
- NEW per-user notifications (`Notification.userId`, additive migration 20261212270000): employee notified of assigned task, admin comment/edit/status change, worksheet approved/returned; admins notified of employee progress/comments/status and submitted worksheets. Failure to notify never fails the real action. Employees read/mark only their own notices (`/portal`), admins use `/dashboard/notifications`. Tests: `tests/notifications.test.ts` (4).
- NOT browser-verified: the notification UI (admin page, portal section) and migration on the dev DB.


## Batch 7 (v0.9.6, in progress): reversal approval (maker-checker) - verify-21: 22 files / 179 tests, tsc + eslint + build clean
- Reversing a POSTED entry is now two steps: `requestReversal` (finance.reverse, reason >=3 chars, nothing changes in the books) and `decideReversal` by a DIFFERENT user who also did not enter the original. Approval posts the mirror entry (dated today, so it still works after a period close); rejection needs a reason, is final, and a new request may follow. The old one-step `reverseEntry` no longer exists; `postReversal` is internal.
- Enforced in PostgreSQL too (migration 20261212280000): CHECK requester <> decider; requests born PENDING only, never deleted/truncated, decided = final, one PENDING per entry (partial unique index); FKs to User; trigger refuses any reversal JournalEntry without an APPROVED request whose approver is the entry creator and not the original's creator. Tests include direct-SQL attempts, a concurrent double-approve (exactly one reversal), and separation-of-duties cases (`tests/reversal-approval.test.ts`, 5). Other finance tests now use `reverseVia` (request + approve by two fresh admins).
- Security review (security-reviewer, opus), checked against source: no Critical/High. M1 (direct-DB forged APPROVED request) FIXED (born-pending trigger + user FKs). L1 (request left PENDING on an already-reversed entry under a race) FIXED (row lock on the entry in both functions). L3 label FIXED. NOT done: L2 (store `reversalRequestId` on the mirror entry and verify mirrored lines in a deferred trigger); the requester/approver are in the audit record only. Known limit: two colluding Super Admins can still reverse; a DB superuser can disable triggers (DB-role separation is a separate open item).
- NOT browser-verified: the request/approve buttons on the entry page; migration not yet applied to the dev DB.


## Batch 8 (v0.9.6, in progress): SSRF DNS pinning + least-privilege DB roles - verify-22: 24 files / 229 tests, tsc + eslint + build clean
- SSRF: new `src/lib/safe-fetch.ts` used as the default transport for AI providers. https/443 only, no URL credentials, every resolved address must be public (IPv4 private/loopback/link-local/metadata/CGNAT/multicast, IPv6 loopback/ULA/link-local/mapped/NAT64/6to4/Teredo), the socket connects to the exact validated address (single lookup, rebinding-safe), redirects never followed, 2 MB / 30 s caps. `NEXUS_AI_ALLOW_PRIVATE=true` is the explicit admin opt-in for local models. Tests: `tests/safe-fetch.test.ts` (address table, rebinding/mixed answers, redirect, size cap, pinned single lookup).
- DB roles: owner role (migrations, restore, grants: `MIGRATION_DATABASE_URL`) vs app role (`DATABASE_URL`, data access only; cannot ALTER/DROP/TRUNCATE/CREATE, disable triggers, or update/delete append-only tables). `npm run db:grants` after every migration; `scripts/install.ps1` creates both roles and runs the steps; Admin > Database warns when the server runs as owner/superuser. Tests (`tests/db-roles.test.ts`, 15): real ledger + reversal flow as the restricted role, 12 refused statements. See `docs/database-roles.md`.
- NOT verified: installer run on a clean Windows machine (script changed but not executed here), browser view of the Database warning, and the opus security review result is pending at the time of this entry.

**Batch 8 security review (opus), all 9 findings checked against source:**
- HIGH, fixed: (1) `aiComplete` still defaulted to plain `fetch` (only the Test button was guarded) - now guarded, with a regression test; (2) owner DB URL sat in the `.env` the server loads - moved to `.env.migrate` (never loaded by the app, excluded from the ZIP); (3) temp tables could shadow trigger tables - `REVOKE TEMPORARY` + `search_path` pinned on every integrity function (migration 20261212290000); (4) closed-period lock removable via the Company row - DELETE/re-key blocked by trigger and revoked.
- MEDIUM, fixed: (5) invalid HTTP status from a server could crash `safeFetch` - now rejects; (6) `ProgressHistory`/`Document` added to the restricted lists, plus a test that every table with an append-only trigger is insert-only for the app role.
- LOW, fixed: installer SQL now goes via stdin (no passwords in process arguments) and re-runs sync the app role password; extra IPv6 ranges, already-aborted signals. Not fully fixed: `timeoutMs` is an idle timeout (documented; AI calls also use AbortSignal.timeout); installer still takes `-DbPassword` as a parameter (visible in shell history).
- Final: 24 files / 236 tests, tsc + eslint + build clean.


## Browser verification of batches 3-8 (v0.9.6) - local dev server, dev DB (migrations through 20261212290000 applied), test accounts only
Observed in the built-in browser (admin A/B/C + one employee created in the dev DB; mobile and 1280px widths):
| Check | Result |
|---|---|
| Dev DB migrations 240000-290000 applied at server start; Database page lists them | PASSED |
| Admin Database page warns that the server connects as owner/superuser ("nexus") | PASSED |
| Sidebar/login/forgot/verify show the official logo at original proportions; sidebar has Notifications | PASSED |
| Admin sign-in; Notifications page lists reversal request, "Mark all read" -> 0 unread | PASSED |
| Finance entry: A (creator) sees "Request reversal"; after request neither A nor requester sees approve; admin C sees Approve/Reject; approve posts TX-2026-000005, entry shows "reversed by", audit history shows request + reversal | PASSED |
| 2FA: /login/verify wrong code -> safe error; right code (seeded challenge) -> dashboard; replay of the same code -> 401 | PASSED |
| Admin creates a task for an employee whose job title is "Cost estimation duties" (any title works); employee sees it plus a notification; Start/progress/worksheet submit work; admin receives status, progress and worksheet notifications | PASSED |
| Admin password reset: temporary password shown once; employee login redirected to forced change; other API calls 403 until changed; after change sessions revoked and new password works | PASSED |
| Reset link page: weak password rejected (token kept), strong password accepted, old password 401, reused token rejected | PASSED |
| Close books through 2020-01-31 works; reopening and future dates rejected; onboarding card shows the date | PASSED |
| Audit log page lists sign-in and close-period events | PASSED |
| Employee requesting /dashboard/audit is sent back to /portal | PASSED |
| Account security: wrong password rejected; email change with right password -> "Email is not configured on this server" (no SMTP here) | PASSED (error path) |
Bug found and fixed: the employee /portal page still rendered for an account with a temporary password (API calls were already blocked); it now redirects to /account/password.
NOT verified: real email delivery (no SMTP), the 2FA code arriving by email (a challenge with a known code was seeded directly in the dev DB), company 2FA policy toggle in the UI, backup/restore and AI Provider screens in this run, installer on a clean machine, mobile layouts beyond the pages above.


## Nonce-based CSP (v0.9.6)
- `src/proxy.ts` issues a fresh 128-bit nonce per page request and sets `Content-Security-Policy`; `src/lib/csp.ts` builds it. Pages: `script-src 'self' 'nonce-…' 'strict-dynamic'` (no unsafe-inline/unsafe-eval in production), `style-src 'self' 'nonce-…'`, `object-src/frame-src 'none'`. `style-src-attr 'unsafe-inline'` remains ONLY for style="" attributes (progress-bar widths); attributes cannot run script. Development adds unsafe-eval and ws: for React/HMR only.
- API routes get `default-src 'none'; frame-ancestors 'none'; sandbox`.
- Verified: `npm run build` OK; production server: all 12 page scripts carry the nonce, 0 without; nonce differs per request; API header as above; in the browser the app hydrated (mobile menu works), no CSP violations during normal use, an injected inline `onclick` was blocked (script-src-attr violation) and an external script injection was reported. 3 unit tests added (239 tests / 25 files pass), eslint clean.
- Caveats: the 404 page DOES carry the nonce CSP (verified with curl; an earlier note saying it did not was a measurement error from PowerShell's error-response headers). Pages are now rendered per request (no static caching). `tsc` reported a stale `.next/dev/types` error from the dev server's output folder, not from source. Static-looking inline `<script>` via DOM by a trusted script is permitted by strict-dynamic by design.


## Leads + quotations (v0.9.6)
Built: Lead (stages NEW..QUOTED, LOST needs a reason, follow-up date, notes log, one-time convert to client), Quotation (client OR lead, items with 3-decimal quantities, discount, tax %, exact integer-paisa maths, terms, validity date, print/save-as-PDF view), DRAFT -> SENT -> ACCEPTED/REJECTED/EXPIRED, accepted quotation -> one project at the quoted total (a lead is converted first). Permissions `sales.view/manage` (Super Admin only). Migrations 20261212300000 and 20261212300100.
Enforced in the database: items locked once sent, no quotation deletes, frozen commercial terms after sending, status-flow guard, amount CHECKs (total = subtotal - discount + tax), client-or-lead CHECK; application DB role has no DELETE on Quotation.
Automated: tests/sales.test.ts (8 tests: rounding, role denial, lost-reason rule, lead converts once, status flow, direct-SQL attempts rejected by triggers, validity date, exactly-one project under a race). Full suite 26 files / 247 tests pass; tsc, eslint, `npm run build` clean.
Browser (dev server, dev DB, test admin): live total preview matched the server (149.99 + 25.50 tax = 175.49 for 1.5 x 99.99 at 17%); draft saved; Mark as sent locked it (edit and re-send via API rejected); Accepted; Create project made PR-0007 with contract value PKR 175.49, lead became WON/converted, second project attempt rejected. Fresh page load on the production build shows no CSP console errors; the inline-style CSP warnings seen on the dev server come from Next dev tooling only.
Not verified: lead edit/convert/notes UI clicks (API and service tests cover them), print layout on paper, rejected/expired buttons in the browser, security-reviewer pass for this batch. One backup restore test failed once during a full run and passed on three reruns (single run in isolation and two full suites); cause not found, treat as a possible flake.
Checklist update: Leads [D] and Quotations [D] -> 26 of 36 points = 72.2% (Cost estimation removed from the list at the user's request).

### Security review of leads + quotations (opus security-reviewer) and fixes
No CRITICAL. Found and FIXED (checked against source first): H1 two concurrent draft saves could mix item rows from one save with totals from another (fixed: row lock by compare-and-set before replacing items; send also locks first); M1 huge amounts gave a 500 (fixed: max 13 digits, totals must stay under Decimal(18,2)); M2 updateLead could overwrite a lead converted meanwhile (fixed: compare-and-set); L1 validity end used UTC (fixed: end of day +05:00); L3 converted/lost lead edge cases (a quotation for a converted lead now attaches to its client; a lead with a sent/accepted quotation cannot be marked lost); L4 DB guard gaps (migration 20261212300200: items cannot be moved out of a locked quotation, sentAt/createdById/decidedAt frozen, client link only on ACCEPTED, QuotationItem truncate blocked); L5 lead note + audit now one transaction. Not changed: L6 prefetch requests get no CSP (page body is unaffected; SameSite=Strict; accepted risk, documented). Reviewer-verified OK: authorization on every route/page/service, integer money maths, status compare-and-set, no raw SQL/XSS/mass assignment, audit coverage, CSP nonce.
Tests added for H1/M1/M2/L3 (tests/sales.test.ts, now 10 tests). Result of the fix run is recorded in PROGRESS.md.


## Inventory / materials (v0.9.6)
Built: materials (code MT-nnnn, unit, category, reorder level, active/inactive), append-only stock ledger (receive, issue to project/site, adjust up/down with a mandatory reason), stock on hand = SUM(delta) in exact thousandths, low-stock flag/filter, movement history, per-request idempotency key (double click/retry records once), unit locked once stock has moved. Permission `inventory.manage` (Super Admin only). Migration 20261212310000. Stock is quantity-only: receiving stock does NOT post a ledger entry (stated on the page).
Database-enforced: stock can never go below zero (trigger locks the material row, so two simultaneous issues cannot both pass), inactive materials take no movements, ISSUE must be negative / RECEIVE positive, StockMovement is insert-only (UPDATE/DELETE/TRUNCATE refused; app DB role has INSERT/SELECT only), Material cannot be deleted by the app role.
Tests: tests/inventory.test.ts (8: role denial, exact 3-decimal maths, low stock, no negative stock incl. a concurrent race with a clean error, validation, retry-once, project issue, unit lock + inactive, direct-SQL tamper attempts rejected). Full suite 27 files / 257 tests, tsc, eslint, build clean.
Browser (dev server, test admin): Inventory in the sidebar; created a material through the form, received 50 bags at PKR 1,250.50 and issued 35 (the same request sent twice recorded once) -> on hand 15 and flagged low (reorder 20); an over-issue of 15.001 gave a clean 400 "Not enough stock: 15 on hand"; the low-stock filter listed it. Found and fixed during this run: a trigger refusal surfaced as a 500 (Prisma reports it as a foreign-key error) - now a clean InventoryError, covered by the race test.
Not verified: security-reviewer pass for this batch, project-issue and adjust forms in the browser (covered by service tests), stock valuation/costing (not built on purpose), CSV export.
Checklist: Inventory [D] -> 27 of 36 points = 75.0%.

### Security review of inventory (opus security-reviewer) and fixes
No CRITICAL. FIXED after checking each against source: H1 a backup containing an inactive material (or rows in an unlucky order) could not be restored because the stock guard fired per restored row (fixed: guard switched off inside the restore transaction only, re-enabled before commit, then a no-negative-balance check; restore test now includes a deactivated material with stock history); M2 a balance above the Int range could break list pages (fixed: DB trigger caps a balance at 2,000,000,000 thousandths); M3 a reused request id silently returned an old, different movement (fixed: 409-style refusal when material/amount/kind/project/user differ; the network-error message no longer claims nothing was recorded); M4 thin audit trail (movement id/kind/cost/note and before/after name-unit-category now logged); L5 unit-change race (fixed in the database: trigger refuses a unit change once movements exist); L7 project rules (project only on ISSUE, not on completed/cancelled projects). Not changed: L6 (error text when a deactivation races an issue; no leak), L8 (request id format; admin-only). Reviewer-verified OK: authorization on all routes/pages/services, no negative stock under concurrency, immutable history and grants, input handling, no employee/portal exposure.
Tests: inventory 9, backup restore extended; full suite result recorded in PROGRESS.md. Restore of the new guard was tested with the fix in place; the failing-before state was not re-created.


## Site activity feed (v0.9.7)
Built: append-only feed of site updates (types Progress / Problem-delay / Delivery / Safety, text up to 2000 chars). Admin page /dashboard/activity (post to any open project, filter by project and type); employee portal section "Site update" (post only to projects the employee is currently assigned to; sees only their own recent posts). Permissions `site.view` (Super Admin only) and `site.post.own` (employees + admin). Employee posts notify admins (problem/safety posts use an alert notice kind). Idempotent via request id (a reused id with different content is refused), 50 posts per author per 24 h, closed (completed/cancelled) projects take no updates. Migration 20261212320000. Not built on purpose: photo attachments in the feed (existing project-file upload still covers photos), edit/delete (a correction is a new entry), email/push delivery.
Database-enforced: non-empty body of at most 2000 characters, UPDATE/DELETE/TRUNCATE refused by trigger, app DB role INSERT/SELECT only.
Tests: tests/site-updates.test.ts (6: assigned-only posting with the same "not found" answer for unassigned and unknown projects, client/employee denial, own-posts-only reads and admin filters, ended assignment and closed project, validation + retry-once + reused-id refusal, tamper attempts rejected in SQL). Full suite 28 files / 264 tests, tsc, eslint, build clean.
Browser (dev server, test accounts): admin posted a "Problem / delay" update through the form and saw it in the feed; a test employee (assigned to one project) saw only that project in the portal, posted a progress update, saw only their own post, got 404 "Not found" for an unassigned project, and was redirected away from the admin feed; admin then saw both posts and the employee's notice. Found and fixed during this run: type labels were blank in the admin page because a constant was exported from a "use client" file (moved to src/lib/site-kinds.ts).
Not verified: a security-reviewer pass for this batch, photo attachments (absent), mobile layout of the new portal block.
Checklist: Site activity feed [D] -> 28 of 36 points = 77.8%.


## Report exports: PDF and Excel (v0.9.8)
Built: the five reports (Profit & Loss, Cash Flow, Trial Balance, Project Profitability, Receivables) now export as CSV, Excel (.xlsx) and PDF from the Reports page (buttons CSV / Excel / PDF; `GET /api/reports/<name>?format=csv|xlsx|pdf`). All three formats are rendered from ONE table built by `reportTable()` (src/server/reports.ts), so they cannot disagree; amounts stay decimal strings end to end. Same permission as before (`reports.view`, Super Admin), each export audited with its format. Libraries: pdfkit 0.21.0 (PDF; marked a server-external package) and fflate 0.8.4 (zip for the hand-written XLSX writer, src/lib/xlsx.ts); no spreadsheet library with a large dependency tree.
Behaviour worth knowing: XLSX stores text as inline strings, never formulas, so a name starting with = + - @ cannot execute in Excel; amounts are numeric cells (format #,##0.00) up to 15 digits and exact text beyond that; header row frozen. PDF is A4 (landscape when the table has more than five columns), repeated header row, page numbers, company name from Settings. KNOWN LIMIT: PDF uses the built-in Latin fonts, so Urdu/other-script text prints as "?" (CSV and Excel keep it intact); for Urdu on paper use the browser print of the on-screen report. Embedding an Urdu font needs a text-shaping engine and was not attempted.
Tests: tests/report-export.test.ts (6: exact amount formatting, admin-only for every format, valid PDF for all five reports, XLSX structure/escaping/no formulas/Urdu preserved/exact number, CSV/XLSX/PDF same data + audit format, big amounts/empty report/unsupported characters). Full suite 29 files / 270 tests, tsc, eslint, build clean.
Verified in the running app (dev server and a production `next start` on the dev database, test admin): all three formats download with the right content type for P&L and Project Profitability, a bad format gives 400, no session gives 401; the PDF content was read back (title, period, rows, totals, "Page 1 of 1", landscape for the 9-column report); the Reports page shows the three buttons. Not verified: opening the files in Microsoft Excel / a PDF viewer (this machine has neither a PDF renderer nor Excel in the session, so layout was checked from the file contents, not by eye), very long reports across many PDF pages, security-reviewer pass for this batch.
Note: `npm audit --omit=dev` reports 3 high advisories, all in the Prisma CLI toolchain (effect, via prisma); none come from the new packages; fixing means a Prisma downgrade, so it is deferred.
Checklist: Reports PDF/XLSX [D] -> 29 of 36 points = 80.6%.


## AI Assistant (v0.9.9)
Built: admin-only chat page /dashboard/assistant (sidebar "AI Assistant") backed by `askAssistant()` (src/server/assistant.ts) on top of the existing provider layer (`aiComplete`: encrypted key, SSRF-guarded transport, daily call limit, usage metadata). NEXUS works fully without it: with no provider configured the page only offers a link to AI providers. Permission `ai.use` (Super Admin only). The assistant is read-only text: no tools, no actions, replies rendered as plain text.
What is shared with the provider (visible to the user in "What was shared" after every question, and switchable off per question): the question, up to 6 earlier turns of the current chat, and a server-built company snapshot = project code/name/status/contract/budget/income/expenses/profit/receivable, counts of pending approvals, tasks (by status, overdue), daily reports waiting, leads, quotations, active employees, clients, site updates (7 days) and low-stock material names. NOT shared: client or employee names, phones, emails, bank details, ledger lines, notes, site-update text, documents, keys. All figures are computed by the server from posted entries; the system prompt tells the model to use only the snapshot, never invent numbers, treat snapshot and user text as data, and not do building cost estimates. Chat is not stored; only usage metadata (counts, latency) and an audit event without the question or answer are kept. Limits: 1000-char question, 30 questions per hour per user, plus the provider's daily limit.
Tests: tests/assistant.test.ts (6, with a faked provider transport, no real AI call): admin-only, snapshot has figures but none of the seeded private client/employee/phone/note/key values and neutralises markup in project names, request carries question + history + snapshot but never the API key, summary-off sends no company data, input validation + audit/usage hold no question or answer, hourly limit, provider errors scrubbed of the key. The test removes its provider afterwards because ai-providers.test.ts assumes an empty table. Full suite 30 files / 276 tests, tsc, eslint, build clean.
Browser (dev server, test admin): page shows the active provider and privacy notice; a question to the existing dummy-key Gemini provider returned the safe message "Provider returned HTTP 400: API key not valid" (real call to Google, no key leak); with a local mock OpenAI-compatible server (temporary NEXUS_AI_ALLOW_PRIVATE for 127.0.0.1, removed afterwards, mock provider deleted, dummy Gemini restored as default) a Roman-Urdu question was answered, the mock confirmed it received a Bearer key, the snapshot (7 project rows) and the question, and the "What was shared" panel showed exactly the snapshot with no client names.
NOT verified: a real answer from a real provider (needs the owner's own API key; the quality of answers, languages and whether the model obeys the "only use the snapshot" rule are unknown until then), prompt-injection resistance of real models (mitigated by design: read-only, plain-text output, no tools), security-reviewer pass for this batch, mobile layout.
Checklist: AI Assistant [D, mock-verified] -> 30 of 36 points = 83.3%.

### Security review of the AI Assistant (opus security-reviewer) and fixes
No CRITICAL/HIGH. FIXED after checking each against source: M1 the privacy notice wrongly said "no client names" although project names are sent as written and may contain a client's name (notice now says so; summary stays switchable per question); M2 one long answer (up to ~3,500 chars) was sent back as history and then rejected by the 2,000-char turn limit, breaking the chat until "New chat" (turns are now trimmed, not rejected); M3 hourly/daily limits could be exceeded by parallel requests because usage is written after the answer (one question at a time per user; a parallel one is refused with 429); L4 limit errors now return 429 instead of 400; L5 pipes in project/material names could fake table columns (removed); L8 audit stores the provider id, not its label. Accepted: L6 forged history roles (admin-only, no tools or actions; commented in code); L7 company summary on by default (notice shown before the first question; owner can switch it off per question). Reviewer-verified OK: authorization and CSRF, snapshot only in the system field for every provider kind, no markup/newline injection into the snapshot block, posted-only figures, prompt size under the cap, plain-text rendering, no key in logs/errors/audit/usage, no new SSRF input, timeouts.
Tests now: 30 files / 277 tests, tsc, eslint, build clean. Known limit: the in-flight guard lives in one server process (fine for the single-server install; a multi-server setup would need a shared lock). Real-provider answers remain unverified until the owner adds their own key.


## Release documentation (v0.10.0)
Written/refreshed: README.md (status, features, install, first run with setup key, AI note, private-repo-is-not-a-live-URL statement), RELEASE_NOTES.md (0.10.0 incl. upgrade steps, "not verified", known limits, not built), docs/windows-installation.md (current installer behaviour, no hard-coded admin name, backups on day one, upgrade procedure incl. db:grants after every migration), docs/architecture.md, docs/security.md (threat model matched to what is built, known gaps), docs/roadmap.md (current status instead of the old phase table), new docs/ai-setup.md (providers, OpenAI-compatible endpoints, key protection, assistant privacy, what is unverified). Version bumped 0.9.5 -> 0.10.0 and package name al-hamid-nexus -> al-hameed-nexus (package-lock synced; no database identifiers or historical migrations renamed).
Checks done: all relative links in README/RELEASE_NOTES/docs resolve; every script and npm command named in the docs exists; text claims were taken from code/tests of this session (setup form fields, installer behaviour, env variables); build clean; a search of the project for API-key patterns found only fake test keys and the documented dev-only local database password (the key the user pasted in chat is nowhere in the project).
Not verified: the documents were not tried by someone following them on a clean machine; the final ZIP was NOT built (project is not complete); no LICENSE file was added (a licence choice is the owner's decision); `git` is not installed on this machine (needed later for the private GitHub repository, along with a GitHub login that only the owner can provide).
Checklist: Release docs [P -> D] counted as +0.5 -> 30.5 of 36 points = 84.7%.


## Project workspace tabs (v0.10.0, no schema change)
Project page now has tabs (`?tab=`): Overview (milestones, team, history, edit), Tasks, Materials (issued quantities per material), Labour (approved/waiting hours per employee), Finance (ledger entries for the project, posted + pending), Files & photos, Site activity (feed + post form). Tabs are filtered by permission (rbac `can`) and each tab's service re-checks it. New service `src/server/project-tabs.ts`; views in `src/app/dashboard/projects/[id]/tab-views.tsx`. The old "coming later" placeholder was removed.
Tests: tests/project-tabs.test.ts (3: exact per-project stock totals incl. other-project isolation; labour hours without float drift, returned sheets ignored; employees refused). Whole suite 31 files / 280 tests, tsc, eslint, build clean.
Browser (dev server, throw-away admin account): all 7 tabs render for an admin, tab bar scrolls on a phone-width pane, empty states shown; tabs with real data (stock totals, labour table) verified by the automated tests only, not by eye. Not verified: tabs for the Client role (admin-only page); no timeline/chart or video tab was built.
Checklist: Project workspace tabs [P -> D] +0.5 -> 31 of 36 = 86.1%.


## Client Hunter (v0.10.0, no schema change)
Scope chosen by the owner: import + dedupe. Page /dashboard/client-hunter (sales.manage): paste or choose a CSV/TSV/semicolon list; "Check list" (POST /api/client-hunter/preview, writes nothing) classifies each row New / Already in NEXUS (same phone, email, or name+company as a client or lead) / Repeated in list / Invalid (lead validation); "Import" (POST /api/client-hunter/import) creates only the New rows as leads (source "Client Hunter import", status NEW) in one all-or-nothing transaction with one audit event (counts only). Phone formats 0300-…, +92 300 …, 0092… collapse to one key; a bare name never counts as a duplicate. Score 0-100 = contact completeness, not win probability. Limits: 300 rows, 200,000 characters. Code: src/lib/prospects.ts, src/server/client-hunter.ts, src/components/hunter-import.tsx.
Tests: tests/client-hunter.test.ts (6). Suite 32 files / 286 tests, tsc, eslint, build clean. Browser (dev server, test data only): pasted 3 rows -> 1 new, 1 repeated, 1 invalid; import created 1 lead visible in Leads with source and value. Test lead "Hunter Test One" (LD-0002) remains in the dev DB.
NOT built / unverified: no internet search or places API (needs owner's API key and terms review), no contacting of prospects, no security-reviewer pass yet (input is size-limited, validated by the same lead schema, rendered as React text, permission sales.manage on both endpoints, CSRF via mutation()); a >300-row list must be split; Excel .xlsx files are not read (save as CSV).
Checklist: Client Hunter [N -> D] +1 -> 32 of 36 = 88.9%.


## Security review: site activity feed, report exports, Client Hunter (security-reviewer, opus; code reading only, nothing executed by the reviewer)
Result: no Critical/High. Authorization, IDOR (employee posts only to assigned projects, same 404 for unassigned/non-existent), XSS rendering, XLSX/XML escaping, response headers, mass-assignment and parser DoS (linear parser, no backtracking regex) held up.
Fixed (7 findings, all confirmed by reading the code and re-tested):
1. Medium - unbounded JSON body in `mutation()`: now streamed with a 1 MB cap, 413 before buffering (also declared Content-Length).
2. Medium (data integrity) - CSV export turned every negative amount into text (`'-1500.00`): exact numbers now pass the formula guard; XLSX/PDF were unaffected.
3. Low-Medium - 50/day site-post cap could be exceeded by parallel requests (each also notified admins): count+create now under a per-author advisory lock; test: 60 parallel posts -> exactly 50.
4. Low - post, audit were not atomic: now one transaction (notification stays best-effort afterwards).
5. Low - CSV formula guard bypass with `;` list-separator locales: cells containing `;` are quoted and a formula character after `;` or tab is neutralised.
6. Low - reports route labelled every failure "401 Not signed in": now 403 / the HttpError status / logged 500.
7. Low - Client Hunter loaded whole tables (50,000-row cap, arbitrary subset) and checked duplicates outside the transaction: now loads only candidate rows (last 7 phone digits, e-mail, lower-cased name, SQL-side) and repeats the check inside the transaction under an advisory lock; test: two simultaneous imports of one list create it once, dashed/+92 stored numbers match.
Tests: tests/hardening-review.test.ts (4) + extra case in client-hunter test; suite 33 files / 290 tests, tsc, eslint, build clean. Not browser-re-verified after these server-side changes (covered by service-level tests; Client Hunter UI path unchanged).
Remaining known: session handling (getSessionUser/revocation) was outside this review's scope (covered by earlier auth reviews); npm audit advisories deferred; no external penetration test.


## PWA + accessibility (v0.10.0)
Found: /manifest.webmanifest already existed (route handler, kept; scope and lang added); no service worker and no offline page; no skip link; unlabeled search inputs (9 pages); empty table headers; unlabeled duplicate navs; `text-accent` (#f06422) link colour only 3.2:1 on white (fails AA 4.5:1).
Done: public/sw.js (offline FALLBACK only: navigations try the network, then show /offline.html; precaches offline.html/css and one icon; never stores pages, API data or documents; old caches deleted on update), public/offline.html + offline.css (no inline style/script because of the CSP), registration only in production (src/components/sw-register.tsx), sw.js served no-cache, proxy matcher skips sw.js/offline files; skip link + `<main id="main">` on all layouts; aria-label on every nav, aria-current="page" in the sidebar, decorative icons aria-hidden, Escape closes the phone menu; aria-label="Search" on all search fields; `scope="col"` on all table headers and an "Actions" sr-only label for empty ones; all `text-accent` text -> `text-accent-ink` (#b8430c, 5.5:1 on white, 4.95:1 on the soft tint). Brand logo and accent fill colour untouched.
Verified: tests/pwa.test.ts (3: manifest+icons exist, SW never caches at runtime/never touches /api, offline page has no inline style/script); DOM audit script over 22 dashboard pages (fields without labels, unnamed buttons/links, images without alt, duplicate ids, h1/main count, lang, empty th): clean after fixes (it found the search fields and empty th first); Escape and aria-current checked in the browser pane at phone width. Suite 34 files / 293 tests, tsc, eslint, build clean. Production server served sw.js (no-cache, text/javascript), manifest (application/manifest+json) and offline.html with 200.
NOT verified: service worker registration and offline page behaviour (the Claude desktop browser pane refused to register any worker: "unknown error fetching the script"; script syntax is valid and served correctly, so this is probably the pane, not the app, but it is unproven); "Add to Home screen" on a real phone; screen reader use; automated WCAG tooling (axe/Lighthouse); keyboard focus order beyond the skip link and phone menu; Urdu/RTL layout.
Checklist: Mobile/PWA/a11y stays [P] (not proven on a real phone/screen reader), score unchanged: 32 of 36 = 88.9%.


## Browser E2E tests (Playwright)
Added devDependency @playwright/test 1.66 (npm package only; NO browser was downloaded: tests drive the Microsoft Edge installed with Windows via channel "msedge"). `npm run e2e` = production build + `playwright test`. e2e/server.mjs starts an isolated throw-away PostgreSQL (random port), applies all migrations, creates temp storage/backup folders and starts the production server on 127.0.0.1:3200 with test-only secrets and setup key; everything is deleted afterwards. The development database is never touched.
Specs (12 tests, ~40 s): 01 setup and auth - fresh install redirects to /setup, wrong setup key refused, Super Admin created, setup closed (/setup -> /login, POST /api/setup 409), wrong password refused, protected page and report API need a session (401), sign-out ends the session; 02 sales/projects - create client, create project for it, all 7 workspace tabs visible and aria-current, milestone add + approve -> 100%, Client Hunter preview (existing / repeated / new) + import + second check shows nothing new; 03 - report exports CSV/XLSX/PDF (status, headers, file signatures, unknown format 400), skip link + focus + one h1 + labelled nav, phone menu opens/marks current page/Escape closes and no sideways scrolling at 375 px, manifest/sw.js/offline.html served.
Real defect found and fixed by the tests: my own accessibility change (sr-only "Actions" header, position:absolute) made the Clients page scroll sideways by 161 px on a phone once it had data; the th is now `relative` so the hidden label stays inside the scrolling table. Re-run: 12/12 pass on a fresh build. vitest 34 files / 293, tsc, eslint clean.
Not covered / limits: finance entry + approval + reversal, inventory, employee portal and employee-only data isolation, document upload, backups, AI settings in the browser; Edge/Chrome only (no Firefox/Safari); not wired to CI; tests use accessible labels except the password fields (their labels include hint text, so they use input names).
Checklist: Automated browser E2E tests [N -> P] +0.5 -> 32.5 of 36 = 90.3%.


## E2E extension: finance + employee (e2e/04-finance.spec.ts, 05-employee.spec.ts) - total 21 tests, ~1 min, all pass on a fresh build
Finance: second Super Admin joins through the one-time invitation link (a reused link is refused); income entry stays PENDING; its maker's own Approve is refused (self-approval limit 0) and it stays pending; the second admin approves -> POSTED; dashboard shows PKR 250,000.00 and the P&L CSV contains the amount; the maker requests a reversal with a reason, cannot approve it himself, the other admin approves -> "reversed by" mirror entry and dashboard revenue returns to zero; cross-origin write refused (4xx, not 5xx); unknown entry id -> 404.
Employee: self-registration -> cannot sign in before approval -> admin approves from the approvals page -> lands in /portal; /dashboard, /finance, /clients, /users, /client-hunter, /backups all redirect to /portal; report, client-export APIs, finance write and Client Hunter import return 401/403; admin assigns the employee to one project, the portal lists only that project (a second project and the contract value are absent), the employee posts a site update and the admin sees it in Site activity.
Test-writing lessons (no product bug found this time): waitForURL(/projects\/[a-z0-9]+$/) also matched /projects/new, so the regexes now exclude "new"; the accept-invite page renders for an already-used link and only refuses on submit (acceptable; the secret is protected server side).
Not covered: inventory, tasks and worksheets, quotations, document upload, backups/restore, AI providers, password reset / 2FA (needs the mail outbox), Firefox/Safari, CI.
Checklist: Automated browser E2E tests stays [P] (broader but not complete): 32.5 of 36 = 90.3%.


## Client Hunter first-visit tutorial (src/components/hunter-tour.tsx)
8-step guided tour on /dashboard/client-hunter: paste list, choose CSV, Check list (duplicates against clients, leads and the list itself), reading the result, what the score means (completeness only), one-click Import as Leads, and where to view/search/manage Leads (link to /dashboard/leads; search, status filter, notes, convert). Each step highlights the real element (data-tour attributes); steps whose element appears only after an action (result table, Score column, Import button) fall back to a nearby section and say when it will appear. Controls: Next, Back, Skip, Finish tutorial, Escape = skip, arrow keys. A "Show tutorial" button in the page header reopens it any time.
Memory: skipped/finished is stored in the browser's localStorage per user id (key nexus.client-hunter-tour.v1.<userId>), so it auto-starts only on the first visit in that browser; a new browser, cleared site data or another device shows it once more. It is not stored on the server.
Verified: manual run in the browser (auto-start, highlight alignment with real result table, Finish saves "done", reload does not restart, Show tutorial reopens); one new Playwright test (22 E2E tests pass on a fresh production build). Bug found and fixed while verifying: overlay was offset because a parent has a CSS transform; it now renders in a portal on document.body.
Not done: no "Help"/"Settings" page exists in the app, so the relaunch button lives in the Client Hunter header; the tour covers only Client Hunter (Leads page is described, not walked through); not tested with a screen reader.


## Final delivery check (2026-12-13)
Run for real: tsc clean; eslint clean; vitest 34 files / 295 tests pass; `npm run build` compiled; `npm run e2e` (fresh production build, isolated PG, Edge) 34/34 pass: setup/auth, client->project->milestone, Client Hunter + tutorial, exports/a11y/phone/PWA, finance maker-checker + reversal, employee isolation, inventory, quotations, tasks/worksheets, documents upload/download, backups create+verify, AI key handling.
Manual in the dev server (real UI + API): tutorial auto-start, Next/Back/Skip/Finish/Escape, "Show tutorial" relaunch, no restart after Finish or reload, phone viewport (no overflow); import edge cases (empty, header only, no name column, name only, bad email, case-different emails, +92/0300/0092 phones, same name different company, repeated rows); import created 2 leads, re-import created 0; duplicate found across phone and email formats; lead search / stage filter / empty state / hostile search text; notes, edit, convert-to-client (second convert returned the same client).
Bugs found and fixed: (1) a quoted value that is never closed silently merged following rows into ONE prospect -> now refused with a clear message (+unit test); (2) scores had no explanation -> each score now shows what earned it ("phone +30, email +20 ...") (+unit and E2E test); (3) tour overlay offset (fixed earlier, portal).
Observations, not changed: PATCH /api/leads/:id is a full replace (the edit form sends every field, but a partial API call blanks omitted phone/email); leads cannot be deleted (no feature); duplicate check uses phone, email, or name+company (a bare name is deliberately not a duplicate; "website" is not a recognised column and is reported as ignored); tutorial memory is per browser.
Not tested: real email delivery (no SMTP), real AI answers (no key, only save/hiding), password reset/2FA, clean-machine install, Firefox/Safari, screen reader, real phone devices, PDF/Excel opened in desktop apps. Dev DB still contains older QA records (LD-0001, LD-0002, qatab user); not part of the ZIP.


## Installer fix (found by the owner's first real install, Windows PowerShell 5.1)
Bug 1: scripts/install.ps1 called RandomNumberGenerator.Fill(), which does not exist on Windows PowerShell 5.1 (only PowerShell 7) -> replaced by Create().GetBytes() (verified on 5.1.26100). Bug 2: a failing psql (wrong postgres password) did not stop the script on 5.1 -> every psql/npm call is now checked and stops with a clear message. Full install on a clean machine is still unverified end to end.


## Attendance, leave approval and salary-paid tick (2026-12-13)
Built: employee portal "My attendance" (Present / Absent / Leave with a required 5-500 character reason; one row per employee per Pakistan-time day; changeable until an administrator decides; last 60 days shown) and "My salary" (Paid / Not yet paid per month, no amounts). Admin: /dashboard/attendance (pending leave, month picker, employee and status filters, per-employee totals, day-by-day table, CSV export, "Correct a day" with a mandatory reason) and /dashboard/salary (one checkbox per active employee per month; ticking notifies the employee once; unticking needs a reason; every change audited). Leave requests also appear on the Approvals page. Approve keeps the day as Leave; reject turns it into Absent. Nobody can decide their own request; a request can be decided only once (two admins racing: one wins).
Database (migration 20261213100000_attendance_salary, additive only): Attendance and SalaryPayment tables; DB checks (leave needs a reason, month format); attendance and salary rows cannot be deleted or truncated (so history is kept); no money column exists. New permissions attendance.mark.own, salary.view.own (employees) and attendance.manage, salary.manage (administrator).
Verified for real: tsc and eslint clean; vitest 35 files / 311 tests pass (16 new in tests/attendance-salary.test.ts: one row per day, leave needs reason, approve/reject, double decision race, own-request guard, employee cannot read or write others' data or admin actions, corrections audited and lock the employee, month totals and filters, two-plus months of history, delete blocked by the database, CSV formula neutralised, salary notified once / re-notified after untick, reason required, future month refused, no amount column); `npm run e2e` on a fresh production build: 39 tests pass (5 new in e2e/10-attendance-salary.spec.ts: employee Present then Leave, admin rejects -> Absent and employee locked; admin correction with reason -> approved Leave; employee cannot reach attendance or salary pages, CSV, salary or correction APIs, cross-origin write refused; admin ticks salary -> employee notified and sees Paid, untick refused without reason; phone width 375 with no overflow). Screenshots of the admin attendance page and the phone portal were checked by eye.
Bug found while testing and fixed: restoring a backup that contains an approved reversal, or books closed through a date, would FAIL (the ledger guards that protect new activity rejected the finished history while it was reloaded in table order). It showed up as an intermittent failure of the existing restore drill depending on which test data existed. Restore now switches those three row rules off inside its single transaction, switches them back on before commit, and re-checks every reversal; regression test added (tests/backup.test.ts). The "closed books" half is fixed the same way but has no dedicated test.
UX fix: the salary checkbox now shows the tick at once and puts it back if the server refuses.
Not covered / limits: "Absent" is never assigned automatically (days nobody marked stay blank); only the current day can be marked by the employee; there is no leave balance or leave type; salary has no amount, deduction or payslip; employees marking attendance for a day other than today is not possible by design; not tested with a screen reader, Firefox/Safari or a real phone.

## Portal tabs, themes, circle charts, profile picture, check-in/out (v0.11)
- Employee portal now has three tabs (Overview, Attendance, Salary); Attendance and Salary left the main page. Tab = `?tab=` link, no script.
- Four colour themes (Light, Dark, Ocean, Forest) stored in a cookie and rendered server-side as `<html data-theme>` (no flash); picker in the sidebar, portal header and login pages. Dark overrides also cover colours written directly in components.
- Circle (donut) charts, plain SVG: employee attendance (last 60 days) and salary (paid/unpaid months); admin attendance (month totals) and salary (paid of all). Legend always writes the numbers (not colour alone); the SVG has a text alternative.
- Profile picture: own picture only (`/api/account/avatar`, PNG/JPEG/WebP, 2 MB, checked by bytes, private storage); shown in the sidebar and portal; set on Account security.
- Attendance In/Out: "Present" saves the check-in time (kept on repeat presses), "Check out" saves the leaving time once and never before check-in. Admins get a notice for each, a "Today" board (who is in, out, not marked), In/Out/Worked columns and the same in the CSV. Migration `20261219140000_attendance_times` is additive (two nullable columns).
- Tests: vitest 324 pass (37 files; new `attendance-times`, `theme-donut`); E2E adds `11-portal-tabs-themes` and In/Out steps in `10`.
- Not tested: Firefox/Safari, a real phone, screen reader, contrast measurement of the dark/ocean/forest themes, and the Vercel deployment of this version (not redeployed yet at the time of writing).

## Employee of the Month, progress graph, blue tick, team chat, reports & Changes, Profile tab (v0.12, 2026-12-19)
- **Employee of the Month**: admin picks one winner per month (Progress & awards page); every employee sees it on the portal. Line graph of tasks done / days present / worksheets per employee for 6 months, numbers also in a table.
- **Blue verified tick** (Rs 1,000, lifetime): "Get verified" saves a request and opens WhatsApp to the number in env `NEXUS_WHATSAPP` (not in the code). Admin approves on Approvals after the payment arrives. One pending request per person (DB partial unique index), decided once, nobody decides their own, audited, person is notified. Super Admin cannot buy one. The admin cannot remove a tick yet.
- **Team chat**: one company room (admin sidebar "Team chat", portal "Chat" tab). Text up to 2000 characters and one file (PDF, PNG/JPEG/WebP, DOCX, XLSX; checked by content; 4 MB). Files are private (signed-in only). Authors delete their own, admin deletes any (audited, file removed). 6 chat themes, kept per browser. Refreshes every 5 s (no live push).
- **Reports & Changes**: "Report a problem or ask for a change" at the bottom of every employee page; admin "Changes & reports" tab with status (New / In progress / Done / Declined) and a reply the employee sees. Page path is stored without query strings.
- **Profile tab** (portal): picture, name and phone (editable), code/position/department (read-only), blue tick, email, two-step sign-in, password.
- Tests: vitest 40 files / 349 passed; Playwright 48/48 passed (new `e2e/12-tick-chat-reports.spec.ts`; fixed a flaky label on the progress page and the salary untick step).
- Deployed to Vercel production with 4 additive migrations on Neon and grants re-applied. Checked live as admin: Changes, Team chat, Approvals (blue tick section) load with no console errors.
- Not tested: real phones, Firefox/Safari, screen readers, real WhatsApp payment flow, chat with many users at once.
- v0.12.1 (same day): 4 more app themes that also change text colours (Royal, Sunset, Rose, Midnight); private "Talk to admin" conversation per employee (all administrators see and answer it; employees cannot open others'); administrators can edit their own name on "My profile & security". vitest 352/352, E2E 50/50. Deployed to Vercel (migration `20261219230000_chat_admin_threads`) and the laptop install updated, built and restarted (LAN 200).
