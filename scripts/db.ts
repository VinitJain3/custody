/** Runs a local PostgreSQL (binaries from npm) on port 5433, keeping data in .pgdata. */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";

async function main() {
  const dir = ".pgdata";
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: "keylend", password: "keylend", port: 5433, persistent: true, initdbFlags: ["--encoding=UTF8"] });
  const fresh = !existsSync(`${dir}/PG_VERSION`);
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase("keylend_app");
  console.log("PostgreSQL ready on port 5433. Press Ctrl+C to stop.");
  const stop = async () => { await pg.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}
main().catch((e) => { console.error(e); process.exit(1); });
