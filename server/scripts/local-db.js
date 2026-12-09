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
    // UTF-8 like production. Without it, Windows' initdb picks WIN1252 and
    // Hebrew text or the ₪ sign can't be stored.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: quiet ? () => {} : (m) => process.stdout.write(String(m)),
    onError: quiet ? () => {} : (m) => console.error(String(m)),
  });
  const fs = await import("node:fs");
  if (!fs.existsSync(path.join(databaseDir, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  const client = pg.getPgClient("postgres", "127.0.0.1");
  await client.connect();
  const { rows } = await client.query(
    "SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = 'iqsona'",
  );
  if (!rows.length) {
    await client.query("CREATE DATABASE iqsona ENCODING 'UTF8' TEMPLATE template0");
  } else if (rows[0].enc !== "UTF8") {
    await client.end();
    await pg.stop();
    throw new Error(
      `${databaseDir} holds a ${rows[0].enc} database. Delete that folder (local data only) ` +
        "and start again to get a UTF-8 database like production.",
    );
  }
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
