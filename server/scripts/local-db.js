/**
 * Local development Postgres without Docker (an alternative to `npm run db:up`).
 *
 * Runs a real Postgres 16 from the `embedded-postgres` dev dependency, on
 * 127.0.0.1:5433 with the same database, user and password as
 * docker-compose.dev.yml, so the DATABASE_URL in .env.example works for both.
 * Data lives in server/.local-pg (git-ignored). Stop with Ctrl+C.
 *
 * Development only: the credentials below are the public dev defaults.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LOCAL_PG_PORT || 5433);
const DIR = path.resolve(here, "..", process.env.LOCAL_PG_DIR || ".local-pg");

export async function startLocalPostgres({ port = PORT, databaseDir = DIR, quiet = false } = {}) {
  const pg = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "iqsona",
    password: "iqsona",
    persistent: true,
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: quiet ? () => {} : (m) => process.stdout.write(String(m)),
    onError: quiet ? () => {} : (m) => console.error(String(m)),
  });
  const fs = await import("node:fs");
  if (!fs.existsSync(path.join(databaseDir, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  const client = pg.getPgClient("postgres", "127.0.0.1");
  await client.connect();
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = 'iqsona'");
  if (!rowCount) await client.query("CREATE DATABASE iqsona");
  await client.end();
  return pg;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pg = await startLocalPostgres();
  console.log(`\nLocal Postgres ready: postgres://iqsona:iqsona@127.0.0.1:${PORT}/iqsona`);
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
