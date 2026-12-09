/**
 * Payment providers. Billing code talks only to this interface, so the
 * provider can be chosen (or changed) without touching checkout, renewals or
 * cancellation.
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
 *   capabilities: { merchantInitiatedCharges: boolean, managedSubscriptions: boolean }
 *     Which of the two renewal models the provider uses (exactly one).
 *
 *   refundPayment({ providerTxnId, amountMinor, currency, idempotencyKey })
 *     -> { ok: true, refundTxnId }. Idempotent per key; throws if unreachable.
 *
 * Merchant-initiated renewals (capabilities.merchantInitiatedCharges):
 *
 *   chargeSavedPaymentMethod({ token, amountMinor, currency,
 *                              idempotencyKey, description })
 *     -> { ok: true, providerTxnId } | { ok: false, providerTxnId?, failureReason }
 *     The provider must honour idempotencyKey, so a retried call never
 *     charges twice. Throwing means "outcome unknown".
 *   lookupCharge({ idempotencyKey }) -> the same result, or null if no charge
 *     was ever made with that key. Used to settle an unknown outcome after
 *     the member cancelled, without risking a new charge.
 *
 *   This server decides when to charge, so cancelling is our own decision.
 *
 * Provider-managed subscriptions (capabilities.managedSubscriptions):
 *
 *   createCheckoutSession also receives recurring: { amountMinor, currency,
 *     interval: "month", startAt } and the provider creates the subscription.
 *   parseNotification additionally returns providerSubscriptionId and the
 *     types "subscription_renewed", "subscription_renewal_failed" and
 *     "subscription_ended".
 *   cancelSubscription({ providerSubscriptionId, idempotencyKey }) -> { ok }
 *     Must succeed before the provider stops charging; we retry until it does,
 *     and refund any renewal that arrives after the member cancelled.
 *
 * Optional:
 *   idempotentCharges / idempotentRefunds: false when the provider has no
 *     idempotency key. Billing then never re-sends a charge or refund whose
 *     outcome is unknown: it calls lookupCharge, or flags it for a person.
 *   acceptsCheckouts: false keeps checkout closed (e.g. renewals unconfirmed).
 *   createCheckoutSession may also return providerSessionRef and
 *     providerCustomerRef, stored on the checkout for verification.
 *   findCheckoutPayment(checkout): reconciliation of a checkout whose
 *     callback never arrived; returns an event like parseNotification or null.
 *   parseNotification may be async and receives a second argument
 *     { findCheckout(ref) }; it may return { type: "ignored" }, and may throw
 *     PaymentOutcomeUnknown when it charged and lost the answer.
 *
 * No provider is ever called inside a database transaction (see
 * server/src/billing/subscriptions.js).
 */
import { config } from "../config.js";
import { mockManagedProvider, mockProvider } from "./mock.js";
import { payPlusFromConfig } from "./payplus.js";

export { InvalidNotification, PaymentOutcomeUnknown } from "./errors.js";

const PROVIDERS = { mock: mockProvider, mock_managed: mockManagedProvider };

/** The provider for new checkouts, or null when none is configured. */
export function checkoutProvider() {
  const provider = providerByName(config.paymentProvider);
  // A provider may refuse new checkouts while a capability they promise is unconfirmed.
  return provider && provider.acceptsCheckouts !== false ? provider : null;
}

/** The provider by name (for notifications and renewals of existing subscriptions). */
export function providerByName(name) {
  // Built on each call: it reads its credentials from config, null while incomplete.
  if (name === "payplus") return payPlusFromConfig();
  const provider = PROVIDERS[name];
  if (!provider) return null;
  if (name.startsWith("mock") && config.isProd) return null;
  return provider;
}
