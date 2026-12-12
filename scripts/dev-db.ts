/**
 * Starts a LOCAL development PostgreSQL (real PostgreSQL binaries via `embedded-postgres`).
 * Data lives in .devdata/ (git-ignored). For production use a normal PostgreSQL install
 * (see docs/windows-installation.md).
 */
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";

const dataDir = path.resolve(process.env.DEV_PG_DIR ?? ".devdata/pg");
const port = Number(process.env.DEV_PG_PORT ?? 54329);
const user = "nexus";
const password = "nexus_dev_only";

async function main() {
  const fresh = !fs.existsSync(path.join(dataDir, "PG_VERSION"));
  // UTF8 is mandatory: Urdu names/notes must be storable (Windows defaults can pick WIN1252).
  const pg = new EmbeddedPostgres({ databaseDir: dataDir, user, password, port, persistent: true, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase("alhamid_nexus");
  console.log(`DATABASE_URL=postgresql://${user}:${password}@127.0.0.1:${port}/alhamid_nexus`);
  console.log("Dev PostgreSQL running. Ctrl+C to stop.");
  const stop = async () => { await pg.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}

main().catch((e) => { console.error(e); process.exit(1); });
