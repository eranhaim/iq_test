import crypto from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { config } from "../config.js";
import { sql } from "../db.js";

/** Checkout references look like IQ-7F3K9QX2 (see routes/checkout.js). */
const REF_RE = /\bIQ-[A-Z0-9]{8}\b/;

/**
 * UPay payment notifications (the form's `ipnurl`).
 *
 * UPay's notification format and how to verify it aren't public yet, so for
 * now every notification is stored as 'unverified' and grants nothing. Once
 * UPay documents the fields (transaction id, amount, status, standing-order
 * id, a signature or a verify-by-API call), this handler will verify the
 * payment, mark it 'paid' and activate or renew the subscription.
 *
 * The URL carries a secret key (?key=...), so random posts are rejected.
 */
export const upay = new Hono();

const keyMatches = (given) => {
  const expected = config.upayIpnKey;
  return (
    expected.length > 0 &&
    typeof given === "string" &&
    given.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  );
};

async function readPayload(c) {
  const type = c.req.header("content-type") || "";
  const query = c.req.query();
  delete query.key;
  if (c.req.method !== "POST") return query;
  if (type.includes("application/json")) {
    return { ...query, ...(await c.req.json().catch(() => ({}))) };
  }
  const form = await c.req.parseBody().catch(() => ({}));
  return { ...query, ...Object.fromEntries(
    Object.entries(form).filter(([, v]) => typeof v === "string"),
  ) };
}

upay.all("/ipn", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
  if (!keyMatches(c.req.query("key"))) return c.text("forbidden", 403);

  const payload = await readPayload(c);

  // Match the notification to a checkout by the ref we put in paymentdetails,
  // falling back to an email field if UPay sends the payer's email.
  const ref = Object.values(payload)
    .map((v) => (typeof v === "string" ? v.match(REF_RE)?.[0] : null))
    .find(Boolean);
  const [checkout] = ref
    ? await sql`SELECT ref, email, user_id FROM checkouts WHERE ref = ${ref}`
    : [];
  const email =
    checkout?.email ||
    (typeof payload.email === "string" ? payload.email.trim().toLowerCase() : null);
  const [user] = checkout?.user_id
    ? [{ id: checkout.user_id }]
    : email
      ? await sql`SELECT id FROM users WHERE lower(email) = ${email}`
      : [];

  await sql`
    INSERT INTO payments (user_id, provider, status, raw)
    VALUES (${user?.id ?? null}, 'upay', 'unverified',
            ${sql.json({ method: c.req.method, ip: c.get("ip"), ref: ref ?? null, email, payload })})`;
  console.log("upay notification stored", Object.keys(payload));
  return c.text("OK");
});
