import { Hono } from "hono";
import { runBilling } from "../billing/subscriptions.js";
import { DAY, HOUR, clock } from "../clock.js";
import { sql } from "../db.js";

/**
 * Local development helpers, mounted only when DEV_TOOLS=1 outside
 * production (see config.devTools). They let you walk a subscription through
 * its lifecycle by hand: move the clock, run the billing job, read the mock
 * email outbox.
 */
export const dev = new Hono();

dev.get("/clock", (c) => c.json({ now: clock.now(), offsetHours: clock.offsetMs() / HOUR }));

dev.post("/clock", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  if (body.reset) clock.reset();
  const days = Number(body.advanceDays) || 0;
  const hours = Number(body.advanceHours) || 0;
  if (days < 0 || hours < 0 || days > 400) return c.json({ error: "invalid" }, 400);
  clock.advance(days * DAY + hours * HOUR);
  const billing = body.runBilling === false ? null : await runBilling();
  return c.json({ now: clock.now(), offsetHours: clock.offsetMs() / HOUR, billing });
});

dev.post("/billing/run", async (c) => c.json(await runBilling()));

dev.get("/emails", async (c) => {
  const to = c.req.query("to");
  const rows = await sql`
    SELECT id, to_email, template, lang, subject, body, created_at FROM email_outbox
    ${to ? sql`WHERE lower(to_email) = ${to.toLowerCase()}` : sql``}
    ORDER BY id DESC LIMIT 50`;
  return c.json({ emails: rows });
});
