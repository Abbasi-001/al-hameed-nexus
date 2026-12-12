# Windows installation guide (office server)

> A browser cannot create folders or install PostgreSQL. These steps run once, locally, by the person who will run the server.
> **`scripts\install.ps1` has not yet been tested on a clean Windows machine.** Read its output carefully and tell us what differs.

## 1. Install prerequisites (once)
1. **Node.js 22+ LTS** — https://nodejs.org
2. **PostgreSQL 16+** — https://www.postgresql.org/download/windows/ (remember the `postgres` password you set). Keep port 5432 and leave "listen addresses" at localhost. Never expose 5432 to the network.

## 2. Copy the project
Unzip the release ZIP to e.g. `D:\AlHamidNexus\app`.

## 3. Install
Open PowerShell in that folder:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -DbPassword "A-Strong-DB-Password" -PgAdminPassword "<postgres password>" -DataDir "D:\AlHamidNexusData"
```
It creates the database owner role, a least-privilege application role and the UTF8 database, the private data folders (`files`, `backups`), a `.env` with newly generated secrets (restricted to your Windows user) and a separate `.env.migrate` with the owner login (the web server never reads it), then installs packages, applies migrations, grants the app role data access and builds the app. It prints a **one-time setup key**; keep the window or read `NEXUS_SETUP_TOKEN` in `.env`.
Different DB host/port/name/user? Use `-DbHost -DbPort -DbName -DbUser`.

## 4. Start
```powershell
scripts\start.ps1 -Port 3000            # this computer only
scripts\start.ps1 -Port 3000 -Lan       # office network (then allow TCP 3000 in Windows Firewall for the office subnet only)
```
Open http://localhost:3000. The **Setup screen** appears: enter the setup key and create **your own** Super Administrator (full name, username, email, a strong password of 12+ characters). There is no default account. Setup closes permanently afterwards. Then use the onboarding checklist, and **User management** to invite a second administrator if you want one.
Run the server as a Windows service or scheduled task at startup if it must survive reboots (not provided by the installer).

## 5. Phones and other devices
Connect to the same office network (or your VPN) and open `http://<server-ip>:3000`; use "Add to Home screen". Put HTTPS in front (a reverse proxy such as Caddy) and set `NEXUS_HTTPS="true"` (and `NEXUS_TRUST_PROXY="true"` only if the proxy sets `X-Forwarded-For`) **before** exposing it beyond the office LAN.

## 6. Optional features
- **Email** (sign-in codes, password reset): set the `NEXUS_SMTP_*` values and `NEXUS_MAIL_MODE` in `.env`; see [email-and-2fa.md](email-and-2fa.md). Real delivery has not been verified without your SMTP account.
- **AI**: after first sign-in, see [ai-setup.md](ai-setup.md).

## 7. Backups (do this on day one)
```powershell
powershell -File scripts\schedule-backup.ps1 -Time 02:00      # elevated PowerShell, once
```
Backups are encrypted with a key derived from `NEXUS_ENCRYPTION_KEY`. Copy the backup folder to a second disk or machine regularly, and store a copy of `.env` **offline**: without that key neither encrypted backups nor stored AI keys can be recovered. Practise a restore on a spare machine at least once: [backup-restore.md](backup-restore.md).

## 8. Upgrading to a newer release
1. Take a backup (Backups page or `npm run backup`) and stop the server.
2. Replace the application files with the new ZIP's contents; **keep** your `.env`, `.env.migrate` and the data folder.
3. In the project folder: `npm ci`, `npm run db:migrate`, then **`npm run db:grants`** (re-run after every migration so new tables get the right permissions), `npm run build`.
4. Start the server and check the Database page.

## 9. Keep safe
- Use Windows disk encryption (BitLocker) on the server and keep Windows updated.
- Open only the app port, only to the office network.
- Do not paste `.env` contents, API keys or the setup key into chats or tickets.