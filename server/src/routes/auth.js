import crypto from "node:crypto";
import { Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { config } from "../config.js";
import { sql } from "../db.js";
import { sendLoginCode } from "../email.js";
import { recordEvent } from "./events.js";
import {
  SESSION_COOKIE,
  cookieOptions,
  randomToken,
  sha256,
} from "../middleware.js";

const CODE_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_EMAIL_HOUR = 5;
const MAX_CODES_PER_IP_HOUR = 20;
const SESSION_DAYS = 30;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

const hashCode = (email, code) =>
  crypto.createHmac("sha256", config.secret).update(`${email}:${code}`).digest("hex");

const safeEqual = (a, b) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const auth = new Hono();

auth.post("/request-code", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  const lang = typeof body.lang === "string" ? body.lang.slice(0, 5) : "en";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return c.json({ error: "invalid_email" }, 400);
  }

  const ip = c.get("ip");
  const [{ byEmail, byIp }] = await sql`
    SELECT
      count(*) FILTER (WHERE lower(email) = ${email})          AS "byEmail",
      count(*) FILTER (WHERE ${ip}::text IS NOT NULL AND ip = ${ip}) AS "byIp"
    FROM login_codes WHERE created_at > now() - interval '1 hour'`;
  if (byEmail >= MAX_CODES_PER_EMAIL_HOUR || byIp >= MAX_CODES_PER_IP_HOUR) {
    return c.json({ error: "rate_limited" }, 429);
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await sql`
    INSERT INTO login_codes (email, code_hash, expires_at, ip)
    VALUES (${email}, ${hashCode(email, code)},
            now() + make_interval(mins => ${CODE_TTL_MIN}), ${ip})`;
  await sendLoginCode(email, code, lang);
  return c.json({ ok: true });
});

auth.post("/verify", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
  if (!EMAIL_RE.test(email) || code.length !== 6) {
    return c.json({ error: "invalid_code" }, 400);
  }

  // Only the newest outstanding code counts.
  const [pending] = await sql`
    SELECT id, code_hash, attempts FROM login_codes
    WHERE lower(email) = ${email} AND used_at IS NULL AND expires_at > now()
    ORDER BY created_at DESC LIMIT 1`;
  if (!pending) return c.json({ error: "invalid_code" }, 400);
  if (pending.attempts >= MAX_ATTEMPTS) {
    return c.json({ error: "too_many_attempts" }, 429);
  }
  if (!safeEqual(pending.code_hash, hashCode(email, code))) {
    await sql`UPDATE login_codes SET attempts = attempts + 1 WHERE id = ${pending.id}`;
    return c.json({ error: "invalid_code" }, 400);
  }
  const claimed = await sql`
    UPDATE login_codes SET used_at = now()
    WHERE id = ${pending.id} AND used_at IS NULL RETURNING id`;
  if (claimed.length === 0) return c.json({ error: "invalid_code" }, 400);

  const visitorId = c.get("visitorId");
  const role = config.adminEmails.includes(email) ? "admin" : "user";
  const lang = typeof body.lang === "string" ? body.lang.slice(0, 5) : null;

  const [user] = await sql`
    INSERT INTO users (email, role, lang, first_visitor_id, last_login_at)
    VALUES (${email}, ${role}, ${lang}, ${visitorId}, now())
    ON CONFLICT (lower(email)) DO UPDATE
      SET role = EXCLUDED.role, last_login_at = now()
    RETURNING id, email, name, role, (xmax = 0) AS created`;

  const token = randomToken();
  await sql`
    INSERT INTO sessions (token_hash, user_id, user_agent, ip, expires_at)
    VALUES (${sha256(token)}, ${user.id}, ${c.req.header("user-agent")?.slice(0, 300)},
            ${c.get("ip")}, now() + make_interval(days => ${SESSION_DAYS}))`;

  // Attach this browser's anonymous history to the account.
  await sql`UPDATE events SET user_id = ${user.id}
            WHERE visitor_id = ${visitorId} AND user_id IS NULL`;
  // Quiz attempts from this browser, or where this email was given after the
  // quiz (often on another device), belong to this account.
  await sql`UPDATE quiz_attempts SET user_id = ${user.id}
            WHERE user_id IS NULL
              AND (visitor_id = ${visitorId} OR lower(email) = ${email})`;
  await sql`UPDATE checkouts SET user_id = ${user.id}
            WHERE user_id IS NULL AND lower(email) = ${email}`;

  c.set("user", user);
  await recordEvent(c, user.created ? "signup" : "login");

  setCookie(c, SESSION_COOKIE, token, cookieOptions(SESSION_DAYS * 24 * 60 * 60));
  const { created, ...publicUser } = user;
  return c.json({ user: publicUser });
});

auth.post("/logout", async (c) => {
  const tokenHash = c.get("sessionHash");
  if (tokenHash) await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.json({ ok: true });
});
