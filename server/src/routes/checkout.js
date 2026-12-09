import crypto from "node:crypto";
import { Hono } from "hono";
import { PLAN, consentText, introEnd } from "../billing/plan.js";
import { hasPremiumAccess } from "../billing/subscriptions.js";
import { clock } from "../clock.js";
import { config } from "../config.js";
import { sql } from "../db.js";
import { checkoutProvider } from "../payments/index.js";
import { recordEvent } from "./events.js";

const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REUSE_PENDING_MS = 30 * 60 * 1000;

const newRef = () =>
  "IQ-" + Array.from(crypto.randomBytes(8), (b) => REF_CHARS[b % REF_CHARS.length]).join("");

const UUID_RE = /^[0-9a-f-]{36}$/i;
const LANGS = new Set(["en", "he", "es", "ru", "it"]);

export const checkout = new Hono();

/**
 * Starts a payment for the visitor's quiz attempt. Prices come from the
 * server's plan, never from the page. The buyer must have ticked the
 * recurring-billing consent box for the current terms version; the consent
 * is stored with the checkout. Returns where to send the browser (the
 * provider's hosted payment page). Card details never touch this server.
 */
checkout.post("/", async (c) => {
  const provider = checkoutProvider();
  if (!provider) return c.json({ error: "checkout_unavailable" }, 503);

  const body = await c.req.json().catch(() => ({}));
  const attemptId = typeof body.attemptId === "string" ? body.attemptId : "";
  const lang = LANGS.has(body.lang) ? body.lang : "en";
  if (!UUID_RE.test(attemptId)) return c.json({ error: "invalid_attempt" }, 400);
  if (body.consent?.accepted !== true || body.consent?.termsVersion !== PLAN.termsVersion) {
    return c.json({ error: "consent_required", termsVersion: PLAN.termsVersion }, 400);
  }

  const user = c.get("user");
  const visitorId = c.get("visitorId");
  const [attempt] = await sql`
    SELECT id, email, user_id, unlocked_at FROM quiz_attempts
    WHERE id = ${attemptId}
      AND (visitor_id = ${visitorId} OR (${user?.id ?? null}::uuid IS NOT NULL AND user_id = ${user?.id ?? null}))`;
  if (!attempt) return c.json({ error: "invalid_attempt" }, 400);
  if (attempt.unlocked_at) return c.json({ error: "already_unlocked" }, 409);
  // Signed in: the purchase goes to this account. Otherwise to the email given.
  const email = user?.email || attempt.email;
  if (!email) return c.json({ error: "email_required" }, 400);

  const [buyer] = await sql`
    SELECT s.* FROM users u JOIN subscriptions s ON s.user_id = u.id
    WHERE lower(u.email) = ${email.toLowerCase()}`;
  if (hasPremiumAccess(buyer)) return c.json({ error: "already_member" }, 409);

  const now = clock.now();
  const firstRenewalAt = introEnd(now);
  // Double clicks and refreshes reuse the open checkout instead of creating
  // another one, so one attempt has one live payment at a time.
  let [row] = await sql`
    SELECT id, ref, provider_customer_ref FROM checkouts
    WHERE attempt_id = ${attempt.id} AND visitor_id = ${visitorId} AND status = 'pending'
      AND provider = ${provider.name} AND lower(email) = ${email.toLowerCase()}
      AND created_at > ${new Date(now.getTime() - REUSE_PENDING_MS)}
    ORDER BY created_at DESC LIMIT 1`;
  if (!row) {
    [row] = await sql`
      INSERT INTO checkouts (ref, visitor_id, user_id, attempt_id, email, amount_minor, currency,
        renewal_amount_minor, provider, lang, consent_version, consent_text, consent_at,
        consent_ip, consent_user_agent, created_at)
      VALUES (${newRef()}, ${visitorId}, ${user?.id ?? null}, ${attempt.id}, ${email},
        ${PLAN.initialMinor}, ${PLAN.currency}, ${PLAN.renewalMinor}, ${provider.name}, ${lang},
        ${PLAN.termsVersion}, ${consentText(firstRenewalAt)}, ${now}, ${c.get("ip")},
        ${c.req.header("user-agent")?.slice(0, 300) ?? null}, ${now})
      RETURNING id, ref, provider_customer_ref`;
    await recordEvent(c, "checkout_start", {
      props: { ref: row.ref, amountMinor: PLAN.initialMinor, currency: PLAN.currency },
    });
  }

  const prefix = lang !== "en" ? `/${lang}` : "";
  const session = await provider.createCheckoutSession({
    ref: row.ref,
    amountMinor: PLAN.initialMinor,
    currency: PLAN.currency,
    description: `IQSona: assessment report + ${PLAN.introDays} days of premium (${row.ref})`,
    customerEmail: email,
    providerCustomerRef: row.provider_customer_ref,
    lang,
    returnUrl: `${config.siteUrl}${prefix}/checkout/return?ref=${row.ref}`,
    notifyUrl: `${config.apiPublicUrl}/api/payments/${provider.name}/notify`,
    // Only providers that run the subscription themselves need its terms.
    recurring: provider.capabilities?.managedSubscriptions
      ? { amountMinor: PLAN.renewalMinor, currency: PLAN.currency, interval: "month", startAt: firstRenewalAt }
      : undefined,
  });
  if (session.providerSessionRef || session.providerCustomerRef) {
    // Kept server-side to verify the payment later; never sent to the browser.
    await sql`
      UPDATE checkouts SET provider_session_ref = ${session.providerSessionRef ?? null},
        provider_customer_ref = ${session.providerCustomerRef ?? null}
      WHERE id = ${row.id}`;
  }
  return c.json({ ref: row.ref, redirect: session.redirect });
});

/**
 * Status of a checkout, for the page the provider sends the buyer back to.
 * Only the database decides: query strings on the return URL grant nothing.
 */
checkout.get("/:ref", async (c) => {
  const ref = c.req.param("ref");
  if (!/^IQ-[A-Z0-9]{8}$/.test(ref)) return c.json({ error: "not_found" }, 404);
  const user = c.get("user");
  const [row] = await sql`
    SELECT ref, status, email, paid_at, visitor_id, user_id FROM checkouts WHERE ref = ${ref}`;
  const mine =
    row && (row.visitor_id === c.get("visitorId") || (user && row.user_id === user.id));
  if (!mine) return c.json({ error: "not_found" }, 404);

  let accessUntil = null;
  if (row.status === "paid" && row.user_id) {
    const [sub] = await sql`SELECT current_period_end FROM subscriptions WHERE user_id = ${row.user_id}`;
    accessUntil = sub?.current_period_end ?? null;
  }
  return c.json({
    ref: row.ref,
    status: row.status,
    email: row.email,
    accessUntil,
    signedInAsBuyer: !!user && user.email.toLowerCase() === row.email.toLowerCase(),
  });
});
