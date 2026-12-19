// Starts an isolated stack for the browser tests: a throw-away real PostgreSQL, all migrations, then the PRODUCTION Next.js server.
// Nothing here touches the development database. Run `npm run build` first (the `e2e` npm script does).
import EmbeddedPostgres from "embedded-postgres";
import { execSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PG_PORT = 54390 + Math.floor(Math.random() * 90);
const WEB_PORT = 3200;
if (!fs.existsSync(".next/BUILD_ID")) { console.error("No production build found. Run `npm run build` first."); process.exit(1); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-e2e-"));
const pg = new EmbeddedPostgres({ databaseDir: path.join(dir, "pg"), user: "nexus", password: "e2e", port: PG_PORT, persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
await pg.initialise();
await pg.start();
await pg.createDatabase("nexus_e2e");

const env = {
  ...process.env,
  DATABASE_URL: `postgresql://nexus:e2e@127.0.0.1:${PG_PORT}/nexus_e2e`,
  NEXUS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  NEXUS_SESSION_SECRET: randomBytes(48).toString("base64"),
  NEXUS_STORAGE_DIR: path.join(dir, "files"),
  NEXUS_BACKUP_DIR: path.join(dir, "backups"),
  NEXUS_HTTPS: "false",
  NEXUS_MAIL_MODE: "memory",
  NEXUS_SETUP_TOKEN: "e2e-setup-key-not-a-secret",
  NEXUS_WHATSAPP: "03000000000", // a dummy number for the blue-tick test; WhatsApp is never contacted
};
fs.mkdirSync(env.NEXUS_STORAGE_DIR, { recursive: true });
fs.mkdirSync(env.NEXUS_BACKUP_DIR, { recursive: true });
execSync("npx prisma migrate deploy", { stdio: "inherit", env });

const web = spawn(`npx next start -H 127.0.0.1 -p ${WEB_PORT}`, { stdio: "inherit", env, shell: true });
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  try { if (process.platform === "win32" && web.pid) execSync(`taskkill /pid ${web.pid} /T /F`, { stdio: "ignore" }); else web.kill(); } catch { /* already gone */ }
  await pg.stop().catch(() => undefined);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
web.on("exit", shutdown);
setInterval(() => {}, 1 << 30);