/**
 * Payment providers. Billing code talks only to this interface, so the
 * provider can be chosen (or changed) without touching checkout, renewals or
 * cancellation. A real adapter (for example Allpay, under evaluation, not
 * confirmed) goes next to mock.js and is registered below.
 *
 * Interface (all amounts in minor units, e.g. agorot):
 *
 *   name: string
 *
 *   createCheckoutSession({ ref, amountMinor, currency, description,
 *                           customerEmail, lang, returnUrl, notifyUrl })
 *     -> { redirect: { url, method: "GET" | "POST", fields? } }
 *     A hosted payment page. Card details are entered on the provider's page
 *     only; they never reach this server or the site. The session must ask
 *     the provider to save a reusable payment-method token for renewals.
 *
 *   parseNotification({ rawBody, headers, query })
 *     -> { type: "payment_succeeded" | "payment_failed", providerTxnId, ref,
 *          amountMinor, currency, paymentMethodToken, failureReason }
 *     Must verify the notification is genuine (signature, or a call back to
 *     the provider's API) and throw InvalidNotification otherwise.
 *
 *   chargeSavedPaymentMethod({ token, amountMinor, currency,
 *                              idempotencyKey, description })
 *     -> { ok: true, providerTxnId } | { ok: false, providerTxnId?, failureReason }
 *     A merchant-initiated renewal. The provider must honour idempotencyKey,
 *     so a retried call never charges twice. Throwing means "outcome unknown":
 *     billing retries later with the same key.
 *
 * Recurring charges are started by this server (renewals job), not by a
 * provider-side standing order. So cancelling is purely our decision and no
 * provider call can be "forgotten".
 */
import { config } from "../config.js";
import { mockProvider } from "./mock.js";

export { InvalidNotification } from "./errors.js";

const PROVIDERS = { mock: mockProvider };

/** The provider for new checkouts, or null when none is configured. */
export function checkoutProvider() {
  return PROVIDERS[config.paymentProvider] || null;
}

/** The provider by name (for notifications and renewals of existing subscriptions). */
export function providerByName(name) {
  const provider = PROVIDERS[name];
  if (!provider) return null;
  if (name === "mock" && config.isProd) return null;
  return provider;
}
