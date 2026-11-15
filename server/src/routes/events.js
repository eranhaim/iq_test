import { Hono } from "hono";
import { sql } from "../db.js";

// Event names the browser may send. Server-side events (signup, login,
// quiz_complete, email_captured, checkout_start, payment_*) are recorded by
// their own endpoints.
const CLIENT_EVENTS = new Set([
  "page_view",
  "quiz_start",
  "pricing_view",
  "funnel_step",
]);

const MAX_PROPS_BYTES = 2000;

export async function recordEvent(c, name, { path = null, props = {}, referrer = null } = {}) {
  const user = c.get("user");
  await sql`
    INSERT INTO events (visitor_id, user_id, name, path, props, country, referrer)
    VALUES (${c.get("visitorId")}, ${user?.id ?? null}, ${name}, ${path},
            ${sql.json(props)}, ${c.get("country")}, ${referrer})`;
}

export const events = new Hono();

events.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || !CLIENT_EVENTS.has(body.name)) {
    return c.json({ error: "invalid_event" }, 400);
  }
  let props = body.props && typeof body.props === "object" ? body.props : {};
  if (JSON.stringify(props).length > MAX_PROPS_BYTES) props = {};

  await recordEvent(c, body.name, {
    path: typeof body.path === "string" ? body.path.slice(0, 300) : null,
    referrer: typeof body.referrer === "string" ? body.referrer.slice(0, 300) || null : null,
    props,
  });
  return c.body(null, 204);
});
