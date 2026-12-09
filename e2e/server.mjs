/**
 * Browser-test backend. Starts a throwaway Postgres (port 5435, data in
 * server/.e2e-pg), writes the SYNTHETIC assessment fixture to a temp folder,
 * and serves the API on :3100. Never uses private assessment content, real
 * databases, real payments or real email.
 *
 * A second port (:3101) offers test-only helpers that act on the throwaway
 * database directly (sign a browser in, unlock an attempt). They are not part
 * of the app.
 */
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startLocalPostgres } from "../server/scripts/local-db.js";
import { writeFixture } from "../server/test/assessment-fixture.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PG_PORT = 5435;

const pg = await startLocalPostgres({ port: PG_PORT, databaseDir: path.resolve(here, "..", "server", ".e2e-pg"), quiet: true });
Object.assign(process.env, {
  NODE_ENV: "test",
  PORT: "3100",
  DATABASE_URL: `postgres://iqsona:iqsona@127.0.0.1:${PG_PORT}/iqsona`,
  APP_SECRET: "e2e-secret",
  RESEND_API_KEY: "",
  PROXY_SECRET: "",
  PAYMENT_PROVIDER: "mock",
  MOCK_PROVIDER_SECRET: "e2e-mock-secret",
  SITE_URL: "http://localhost:8100",
  API_PUBLIC_URL: "http://localhost:8100",
  ASSESSMENT_CONTENT_DIR: writeFixture({ perDomain: 2 }),
});

const { sql, migrate } = await import("../server/src/db.js");
await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
await migrate();
const { app } = await import("../server/src/app.js");
const { serve } = await import("../server/node_modules/@hono/node-server/dist/index.mjs");
serve({ fetch: app.fetch, port: 3100 }, () => console.log("e2e API on :3100"));

async function json(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

http
  .createServer(async (req, res) => {
    try {
      const body = await json(req);
      let out = {};
      if (req.url === "/session") {
        // Signs a user in: returns a session token for the "sid" cookie.
        const [user] = await sql`
          INSERT INTO users (email) VALUES (${body.email})
          ON CONFLICT (lower(email)) DO UPDATE SET email = EXCLUDED.email RETURNING id`;
        const token = crypto.randomBytes(32).toString("base64url");
        const hash = crypto.createHash("sha256").update(token).digest("hex");
        await sql`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${hash}, ${user.id}, now() + interval '1 day')`;
        out = { token, userId: user.id };
      } else if (req.url === "/unlock") {
        // Gives an attempt to a user and marks it purchased, as a paid checkout would.
        await sql`UPDATE quiz_attempts SET user_id = ${body.userId}, unlocked_at = now() WHERE id = ${body.attemptId}`;
      } else if (req.url === "/latest-attempt") {
        [out] = await sql`SELECT id, kind, correct, total, invalid_count, lang FROM quiz_attempts ORDER BY created_at DESC LIMIT 1`;
      } else {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out ?? {}));
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  })
  .listen(3101, () => console.log("e2e helpers on :3101"));

const stop = async () => {
  await sql.end({ timeout: 2 }).catch(() => {});
  await pg.stop().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
