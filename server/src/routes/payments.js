import crypto from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handlePaymentEvent, handleSubscriptionEvent } from "../billing/subscriptions.js";
import { config } from "../config.js";
import { sql } from "../db.js";
import { InvalidNotification, PaymentOutcomeUnknown, providerByName } from "../payments/index.js";
import {
  newProviderSubscription,
  newToken,
  readSession,
  renderCheckoutPage,
  signedNotification,
} from "../payments/mock.js";

export const payments = new Hono();

/** Verifies a provider notification and applies it. Shared by HTTP and the mock page. */
export async function processNotification(providerName, { rawBody, headers, query = {} }) {
  const provider = providerByName(providerName);
  if (!provider) return { status: 404, result: "unknown_provider" };
  let event;
  try {
    // Runs outside any transaction: an adapter may call its provider here.
    event = await provider.parseNotification({ rawBody, headers, query }, { findCheckout });
  } catch (err) {
    if (err instanceof InvalidNotification) return { status: 400, result: "invalid_notification" };
    if (err instanceof PaymentOutcomeUnknown) return recordUnknownOutcome(providerName, rawBody, query, err);
    throw err;
  }
  if (event.type === "ignored") {
    if (event.reason?.startsWith("verification_failed")) {
      // Auditable: a payment that did not match its checkout grants nothing.
      await sql`
        INSERT INTO events (visitor_id, name, props)
        VALUES ('system', 'payment_verification_failed',
                ${sql.json({ provider: providerName, ref: event.ref ?? null, reason: event.reason })})`;
      console.warn(`payment verification failed (${providerName}, ${event.ref}): ${event.reason}`);
    }
    return { status: 200, result: "ignored", reason: event.reason };
  }
  const outcome = event.type.startsWith("subscription_")
    ? await handleSubscriptionEvent(provider, event)
    : await handlePaymentEvent(provider, event);
  return { status: 200, ...outcome };
}

async function findCheckout(ref) {
  const [row] = await sql`
    SELECT ref, provider, status, amount_minor, currency, lang, visitor_id, user_id,
           provider_session_ref, provider_customer_ref
    FROM checkouts WHERE ref = ${ref}`;
  return row ?? null;
}

/**
 * A charge was attempted and its answer lost. If the checkout got paid by a
 * concurrent callback meanwhile, nothing is wrong; otherwise an event is
 * recorded for manual reconciliation with the provider.
 */
async function recordUnknownOutcome(providerName, rawBody, query, err) {
  const ref = String(query.ref || "").match(/IQ-[A-Z0-9]{8}/)?.[0] ?? null;
  const checkout = ref ? await findCheckout(ref) : null;
  if (checkout?.status === "paid") return { status: 200, result: "ignored", reason: "settled_concurrently" };
  await sql`
    INSERT INTO events (visitor_id, user_id, name, props)
    VALUES (${checkout?.visitor_id ?? "system"}, ${checkout?.user_id ?? null}, 'payment_outcome_unknown',
            ${sql.json({ provider: providerName, ref, error: err.message.slice(0, 300) })})`;
  console.error(`payment outcome unknown (${providerName}, ${ref}): ${err.message}`);
  return { status: 502, result: "outcome_unknown" };
}

// The buyer's browser coming back from a hosted payment page. Only a hint:
// the adapter looks the transaction up at the provider before anything is
// granted. Then the buyer goes to the site's return page, which reads the
// status from the database.
payments.get("/payplus/return", async (c) => {
  const query = c.req.query();
  const { result } = await processNotification("payplus", { rawBody: "", headers: {}, query });
  if (result === "invalid_notification" || result === "unknown_provider") {
    return c.text("This payment link is not valid.", 400);
  }
  const checkout = await findCheckout(String(query.ref));
  const prefix = checkout && checkout.lang !== "en" ? `/${checkout.lang}` : "";
  return c.redirect(`${config.siteUrl}${prefix}/checkout/return?ref=${checkout.ref}`, 303);
});

payments.post("/:provider/notify", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
  const rawBody = await c.req.text();
  const headers = Object.fromEntries([...c.req.raw.headers].map(([k, v]) => [k.toLowerCase(), v]));
  const { status, result } = await processNotification(c.req.param("provider"), {
    rawBody,
    headers,
    query: c.req.query(),
  });
  if (status !== 200) console.warn(`payment notification refused: ${result}`);
  return c.json({ result }, status);
});

// ---- Mock provider's "hosted payment page" (development and tests only) ----

const mockEnabled = () => !config.isProd;

payments.get("/mock/checkout", (c) => {
  if (!mockEnabled()) return c.json({ error: "not_found" }, 404);
  const token = c.req.query("session") || "";
  const session = readSession(token);
  if (!session) return c.text("This test payment link is invalid or has expired.", 400);
  c.header("Cache-Control", "no-store");
  return c.html(renderCheckoutPage(token, session));
});

payments.post("/mock/complete", bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
  if (!mockEnabled()) return c.json({ error: "not_found" }, 404);
  const form = await c.req.parseBody();
  const session = readSession(typeof form.session === "string" ? form.session : "");
  if (!session) return c.text("This test payment link is invalid or has expired.", 400);
  const outcome = form.outcome;
  if (!["success", "success_renewals_fail", "decline"].includes(outcome)) {
    return c.text("Unknown outcome", 400);
  }
  const succeeded = outcome !== "decline";
  const providerName = session.provider === "mock_managed" ? "mock_managed" : "mock";
  const { rawBody, headers } = signedNotification({
    type: succeeded ? "payment_succeeded" : "payment_failed",
    providerTxnId: `mock_txn_${crypto.randomBytes(10).toString("hex")}`,
    ref: session.ref,
    amountMinor: session.amountMinor,
    currency: session.currency,
    paymentMethodToken:
      succeeded && providerName === "mock" ? newToken(outcome === "success" ? "ok" : "fail") : null,
    providerSubscriptionId: succeeded && providerName === "mock_managed" ? newProviderSubscription() : null,
    failureReason: succeeded ? null : "card_declined",
  });
  // A real provider calls notifyUrl from its own servers; the mock does the
  // same thing in-process, through the same verification path.
  await processNotification(providerName, { rawBody, headers });
  return c.redirect(session.returnUrl, 303);
});
