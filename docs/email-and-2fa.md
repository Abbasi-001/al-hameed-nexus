# Email, two-step sign-in and password reset

## What it does
- **Sign in** with username, or with your *verified* email address, plus password.
- **Two-step sign-in (email code):** after the correct password a 6-digit code is emailed. No session exists until it is entered. The code works once, expires in 10 minutes, allows 5 wrong guesses per code and at most 3 sends per sign-in attempt. Each person can opt in under *Account security*; an administrator can require it for Nobody / Administrators / Employees / Everyone (Company onboarding -> Two-step sign-in policy). An administrator needs a verified address before a policy can cover administrators (prevents self lock-out).
- **Forgot password:** the public page always answers the same ("if that address is registered..."). The emailed link holds a random single-use token valid for 30 minutes; only its HMAC hash is stored. Using it revokes every session, enforces the password policy and sends a notification email.
- **Change email:** current password + a code sent to the NEW address; the old address is notified. The same flow verifies the current address.
- **Administrator reset:** Users page -> Reset password issues a one-time temporary password (shown once, not stored) and forces a change at next sign-in.

## Configuring delivery (server-side only)
Set in the private `.env` (never committed, never in the ZIP): `NEXUS_MAIL_MODE=smtp`, `NEXUS_SMTP_HOST/PORT/SECURE/USER/PASS/FROM`, and `NEXUS_PUBLIC_URL` (the address staff use in the browser; reset links are built from it, never from request headers).
With `NEXUS_MAIL_MODE=off` (default) no email is sent: 2FA sign-ins and email changes fail safely ("Email is not configured"), and forgot-password still answers identically but sends nothing. Do not turn the 2FA policy on before delivery works.

## Testing without a mail server
Automated tests use `NEXUS_MAIL_MODE=memory` (an in-process outbox, refused in production). Real delivery through a provider has **not been verified** in this repository: it needs your SMTP credentials.

## Known limits
Rate limits are in memory (reset on restart; fine for one server). Codes are emailed in plain text by nature of email; anyone with access to the mailbox can use them within their lifetime.
## If email stops working
Run `npm run auth:2fa-off` on the server (needs shell access and the .env). It sets the company policy to OFF and records an audit event. Accounts that opted in themselves keep needing email.

