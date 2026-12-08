import crypto from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { handlePaymentEvent, handleSubscriptionEvent } from "../billing/subscriptions.js";
import { config } from "../config.js";
import { InvalidNotification, providerByName } from "../payments/index.js";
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
    event = provider.parseNotification({ rawBody, headers, query });
  } catch (err) {
    if (err instanceof InvalidNotification) return { status: 400, result: "invalid_notification" };
    throw err;
  }
  const outcome = event.type.startsWith("subscription_")
    ? await handleSubscriptionEvent(provider, event)
    : await handlePaymentEvent(provider, event);
  return { status: 200, ...outcome };
}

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
