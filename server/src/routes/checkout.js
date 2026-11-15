import crypto from "node:crypto";
import { Hono } from "hono";
import { config } from "../config.js";
import { sql } from "../db.js";
import { recordEvent } from "./events.js";

const UPAY_ACTION = "https://app.upay.co.il/API6/clientsecure/redirectpage.php";
const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const newRef = () =>
  "IQ-" +
  Array.from(crypto.randomBytes(8), (b) => REF_CHARS[b % REF_CHARS.length]).join("");

// UPay's form takes "NIS" for shekels; other currencies use their ISO code.
const upayCurrency = (code) => (code === "ILS" ? "NIS" : code);

export const checkout = new Hono();

/**
 * Starts a payment for the visitor's quiz attempt. Returns the UPay form
 * (action + hidden fields) for the browser to submit, so the price and
 * notification URL come from the server, not the page.
 */
checkout.post("/", async (c) => {
  if (!config.upayMerchantEmail) return c.json({ error: "checkout_unavailable" }, 503);

  const body = await c.req.json().catch(() => ({}));
  const attemptId = typeof body.attemptId === "string" ? body.attemptId : "";
  const lang = typeof body.lang === "string" ? body.lang.slice(0, 5) : "en";
  if (!/^[0-9a-f-]{36}$/i.test(attemptId)) return c.json({ error: "invalid_attempt" }, 400);

  const user = c.get("user");
  const [attempt] = await sql`
    SELECT id, email FROM quiz_attempts
    WHERE id = ${attemptId} AND visitor_id = ${c.get("visitorId")}`;
  if (!attempt) return c.json({ error: "invalid_attempt" }, 400);
  const email = attempt.email || user?.email;
  if (!email) return c.json({ error: "email_required" }, 400);

  const ref = newRef();
  await sql`
    INSERT INTO checkouts (ref, visitor_id, user_id, attempt_id, email, amount_cents, currency)
    VALUES (${ref}, ${c.get("visitorId")}, ${user?.id ?? null}, ${attempt.id}, ${email},
            ${config.checkoutAmountCents}, ${config.checkoutCurrency})`;
  await recordEvent(c, "checkout_start", {
    props: { ref, amountCents: config.checkoutAmountCents, currency: config.checkoutCurrency },
  });

  const prefix = lang && lang !== "en" ? `/${lang}` : "";
  const ipnUrl = config.upayIpnKey
    ? `${config.apiPublicUrl}/api/payments/upay/ipn?key=${encodeURIComponent(config.upayIpnKey)}`
    : "";

  return c.json({
    ref,
    action: UPAY_ACTION,
    fields: {
      email: config.upayMerchantEmail,
      amount: (config.checkoutAmountCents / 100).toFixed(2),
      returnurl: `${config.siteUrl}${prefix}/account?checkout=${ref}`,
      ipnurl: ipnUrl,
      paymentdetails: `yourIQ membership ${ref}`,
      maxpayments: "1",
      livesystem: config.upayLive ? "1" : "0",
      commissionreduction: "",
      createinvoiceandreceipt: "0",
      createinvoice: "0",
      createreceipt: "1",
      refername: "UPAY",
      lang: lang === "he" ? "HE" : "EN",
      currency: upayCurrency(config.checkoutCurrency),
    },
  });
});
