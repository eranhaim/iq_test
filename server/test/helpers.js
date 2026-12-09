/**
 * Test harness: a throwaway local Postgres (embedded-postgres, port 5434, data
 * in server/.test-pg) and an HTTP client that calls the Hono app in-process
 * and keeps cookies like a browser. Never touches a real database.
 */
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startLocalPostgres } from "../scripts/local-db.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const TEST_PORT = 5434;

let pg;
let modules;

/** Starts Postgres, loads the app with test-only settings, resets the schema. */
export async function setup() {
  pg = await startLocalPostgres({
    port: TEST_PORT,
    databaseDir: path.resolve(here, "..", ".test-pg"),
    quiet: true,
  });
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: `postgres://iqsona:iqsona@127.0.0.1:${TEST_PORT}/iqsona`,
    APP_SECRET: "test-secret",
    ADMIN_EMAILS: "admin@example.test",
    RESEND_API_KEY: "",
    PROXY_SECRET: "",
    // The local mock payment provider. Nothing leaves this process.
    PAYMENT_PROVIDER: "mock",
    MOCK_PROVIDER_SECRET: "test-mock-secret",
    UPAY_IPN_KEY: "test-ipn-key",
    // The legacy quiz endpoint, which the older billing tests use to create attempts.
    LEGACY_QUIZ: "1",
  });
  const { sql, migrate } = await import("../src/db.js");
  await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate();
  const { app } = await import("../src/app.js");
  modules = { sql, app };
  return modules;
}

export async function teardown() {
  await modules?.sql.end({ timeout: 5 });
  await pg?.stop();
}

/** A browser: remembers cookies between requests. */
export class Browser {
  constructor(app) {
    this.app = app;
    this.cookies = new Map();
  }

  async request(method, url, body, headers = {}) {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await this.app.request(url, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [name, value] = pair.split("=");
      if (/max-age=0/i.test(line) || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // not JSON
    }
    return { status: res.status, json, text };
  }

  get(url) {
    return this.request("GET", url);
  }

  post(url, body) {
    return this.request("POST", url, body);
  }
}

/**
 * Creates a user and signs this browser in as them, the way /api/auth/verify
 * does (session row + sid cookie), without going through email codes.
 */
export async function signIn(sql, browser, email, role = "user") {
  const [user] = await sql`
    INSERT INTO users (email, role) VALUES (${email}, ${role})
    ON CONFLICT (lower(email)) DO UPDATE SET role = EXCLUDED.role
    RETURNING id, email`;
  const token = crypto.randomBytes(32).toString("base64url");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${hash}, ${user.id}, now() + interval '1 day')`;
  browser.cookies.set("sid", token);
  return user;
}

/** Gives a user a membership (status and period end are adjustable). */
export async function makeMember(sql, userId, { status = "active", days = 30 } = {}) {
  await sql`
    INSERT INTO subscriptions (user_id, status, provider, current_period_end)
    VALUES (${userId}, ${status}, 'manual', now() + make_interval(days => ${days}))
    ON CONFLICT (user_id) DO UPDATE SET
      status = EXCLUDED.status, current_period_end = EXCLUDED.current_period_end`;
}
