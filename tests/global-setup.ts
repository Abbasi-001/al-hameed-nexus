import EmbeddedPostgres from "embedded-postgres";
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Spins up a throw-away REAL PostgreSQL, applies every migration, exposes DATABASE_URL to the tests. */
export default async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-test-pg-"));
  const port = 54400 + Math.floor(Math.random() * 500);
  const pg = new EmbeddedPostgres({ databaseDir: path.join(dir, "data"), user: "nexus", password: "test", port, persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("nexus_test");

  const url = `postgresql://nexus:test@127.0.0.1:${port}/nexus_test`;
  process.env.DATABASE_URL = url;
  process.env.NEXUS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.NEXUS_SESSION_SECRET = randomBytes(48).toString("base64");
  process.env.NEXUS_MAIL_MODE = "memory"; // tests read the in-memory outbox; nothing is ever sent
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });

  return async () => {
    await pg.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  };
}
