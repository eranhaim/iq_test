import crypto from "node:crypto";
import { getCookie, setCookie } from "hono/cookie";
import { config } from "./config.js";
import { sql } from "./db.js";

export const SESSION_COOKIE = "sid";
const VISITOR_COOKIE = "vid";
const YEAR = 60 * 60 * 24 * 365;

export const sha256 = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");

export const randomToken = (bytes = 32) =>
  crypto.randomBytes(bytes).toString("base64url");

export function cookieOptions(maxAge) {
  return {
    path: "/",
    httpOnly: true,
    secure: config.isProd,
    sameSite: "Lax",
    maxAge,
  };
}

/**
 * Who is calling. Requests through the Cloudflare Worker carry the real client
 * IP/country plus a shared secret; direct requests (e.g. UPay notifications)
 * get the IP Caddy saw.
 */
export async function clientInfo(c, next) {
  const fromWorker =
    config.proxySecret &&
    c.req.header("x-proxy-secret") === config.proxySecret;
  const forwarded = (c.req.header("x-forwarded-for") || "").split(",")[0].trim();
  c.set("ip", (fromWorker && c.req.header("x-client-ip")) || forwarded || null);
  c.set("country", fromWorker ? c.req.header("x-client-country") || null : null);
  await next();
}

/** Gives every browser a stable anonymous id for analytics. */
export async function visitor(c, next) {
  let id = getCookie(c, VISITOR_COOKIE);
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    id = randomToken(16);
    setCookie(c, VISITOR_COOKIE, id, cookieOptions(YEAR));
  }
  c.set("visitorId", id);
  await next();
}

/** Loads the signed-in user (or null) from the session cookie. */
export async function session(c, next) {
  c.set("user", null);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const tokenHash = sha256(token);
    const [row] = await sql`
      SELECT u.id, u.email, u.name, u.role, u.lang, u.preferred_lang, s.last_seen_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ${tokenHash} AND s.expires_at > now()`;
    if (row) {
      const { last_seen_at: lastSeen, ...user } = row;
      c.set("user", user);
      c.set("sessionHash", tokenHash);
      if (Date.now() - lastSeen.getTime() > 10 * 60 * 1000) {
        await sql`UPDATE sessions SET last_seen_at = now() WHERE token_hash = ${tokenHash}`;
      }
    }
  }
  await next();
}

export async function requireUser(c, next) {
  if (!c.get("user")) return c.json({ error: "not_signed_in" }, 401);
  await next();
}

export async function requireAdmin(c, next) {
  const user = c.get("user");
  if (!user) return c.json({ error: "not_signed_in" }, 401);
  if (user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  await next();
}

/**
 * Private by default: no API response may be stored by the browser or any
 * cache (results, assessment steps and account data are per person).
 */
export async function noStore(c, next) {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const allowedOrigins = () => {
  const origins = new Set([new URL(config.siteUrl).origin]);
  if (!config.isProd) for (const o of ["http://localhost:8000", "http://127.0.0.1:8000"]) origins.add(o);
  return origins;
};

/**
 * Refuses state-changing requests that a browser marks as coming from
 * another site. Session cookies are already SameSite=Lax; this also covers
 * same-site subdomains. Requests without an Origin header (non-browser
 * clients, tests) pass; payment providers' callbacks are mounted before this.
 */
export async function sameOrigin(c, next) {
  if (!SAFE_METHODS.has(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin && !allowedOrigins().has(origin)) return c.json({ error: "cross_origin" }, 403);
  }
  await next();
}
