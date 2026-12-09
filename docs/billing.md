# Billing and subscriptions

How IQSona charges, what a buyer gets, and how to test it locally. Prices and
rules live in one place: [`server/src/billing/plan.js`](../server/src/billing/plan.js).

## The offer

| When | Amount | What |
| --- | --- | --- |
| At checkout | ₪3 (300 agorot) | The IQ result for that quiz attempt (kept for good) + 7 days of premium |
| 7 days after the payment is verified | ₪60 (6,000 agorot) | First month of premium |
| Every month after that | ₪60 | Next month, until the buyer cancels |

The checkout screen shows all of this before payment: the price today, what it
includes, the 7 days, the monthly price with the real first renewal date, and
how to cancel. The buyer must tick an unticked box. The server refuses a
checkout without `consent: { accepted: true, termsVersion }` matching
`PLAN.termsVersion`, and stores with the checkout the canonical consent text,
terms version, language, time, IP and browser.

No countdowns, reviews, discounts or "people tested today" numbers are shown.

## Who decides what

- **Prices**: only the server. The site reads them from `GET /api/billing/plan`.
  Each checkout and subscription row copies the amounts it was sold at, so a
  later price change never changes an existing customer's renewal.
- **Payment status**: only a verified provider notification (signature, amount,
  currency, checkout reference) or a server-initiated renewal charge. The return
  URL the buyer lands on grants nothing; `/checkout/return` asks the server.
- **Renewals** work in either of two modes, chosen by the provider
  (`subscriptions.billing_mode`):
  - `merchant`: the server charges a saved payment-method token when a renewal
    is due. Cancelling is purely on our side: once `next_charge_at` is cleared,
    nothing starts a new charge.
  - `provider`: the provider runs the subscription and notifies us of each
    renewal (`subscription_renewed`, `subscription_renewal_failed`,
    `subscription_ended`). Cancelling also calls the provider; until it
    confirms, `provider_cancel_pending` stays set and the billing job retries.
  In both modes, money taken after a confirmed cancellation is refunded
  automatically (`auto_refund`, then a `refund_issued` email).

## Lifecycle

```
checkout pending ── verified payment ──► trialing (7 days, premium)
                                            │ cancel → canceling (premium to day 7, no charge) → canceled
                                            ▼ day 7: charge ₪60
                         success ◄──────────┴──────────► failure
                            │                               │
                         active (monthly)              past_due (no premium)
                            │ cancel → canceling            │ retry after 1 day, then 3 days
                            │ (premium to period end)       │ success → active
                            ▼ each month: charge ₪60        │ 3rd failure → expired
                                                            │ cancel → canceled now
```

`subscriptionState()` in `server/src/billing/subscriptions.js` turns the row into
one of: `none`, `trialing`, `active`, `canceling`, `past_due`, `canceled`,
`expired`. Column `status` keeps the stored value (`pending`, `trialing`,
`active`, `past_due`, `canceled`, `expired`); `cancel_at_period_end` marks a
cancellation that waits for the period to end.

Billing periods are anchored on the end of the 7 days (`anchor_at`): renewal *n*
ends at `anchor_at + n months` (31 Jan → 28/29 Feb → 31 Mar), so periods don't
drift.

A reminder email goes out 3 days before the first ₪60 charge (once). Each
successful renewal, failure and cancellation also queues an email.

## Access rules

- **Premium** (`hasPremiumAccess`): `trialing` or `active` with the period not
  over, or `canceled` with the paid period not over. `past_due` has no premium.
- **The purchased IQ result is separate from premium.** Paying ₪3 unlocks that
  attempt for good (`quiz_attempts.unlocked_at`). It stays visible after the
  membership is cancelled or expires. While premium is active, the member also
  sees their latest result. *Assumption to confirm with the owner.*
- Admins can still grant free access ("manual", never charged) or end access
  immediately (no further charges, no refund).

## Safety

- Every write that decides money runs in a short transaction that locks the
  row (`SELECT … FOR UPDATE`): checkout for notifications, subscription for
  renewals and cancellation.
- **No lock or transaction is held while a provider is called.** A merchant
  renewal is (1) *claimed*: lock, record a `pending` payment with its
  idempotency key, mark `charging_payment_id`, push `next_charge_at` one hour
  ahead as a lease, commit; (2) *charged* with nothing open; (3) *settled*:
  lock again and apply the answer to the row as it is now. If the member
  cancelled in between, the charge gives no new period and is refunded. The
  same holds for provider-side cancel and refund calls. A test cancels from
  inside the provider call; with a lock held it would hang.
- Duplicate notifications: `payments` has a unique `(provider, provider_txn_id)`;
  a repeat is acknowledged and changes nothing. A *different* successful payment
  for an already-paid checkout, or by a buyer who already has premium, is
  stored with `needs_refund` for an admin.
- Renewal charges carry an idempotency key `renewal:<subscription>:<period>:<attempt>`.
  If the provider's answer is unknown (timeout), the charge is retried an hour
  later with the **same** key, so the provider can't charge twice. If the
  member cancelled meanwhile, the job does not retry: it asks the provider
  (`lookupCharge`) what happened, refunds a charge that went through and closes
  one that never happened. A worker that crashes mid-charge is covered the
  same way.
- Wrong amount, wrong currency, unknown checkout or wrong provider: stored as
  `rejected`, grants nothing.
- No card data ever reaches our server: the buyer pays on the provider's page;
  we keep only the provider's token for the saved method.
- After payment the buyer is **not** signed in automatically (that would let
  anyone who types someone's email take their account). They log in with an
  emailed code; the account is created from the checkout email when the
  payment is verified. Quiz attempts are linked to an account only from the
  browser that took them, never by matching an email.

## The provider interface

[`server/src/payments/index.js`](../server/src/payments/index.js) defines what a
provider must offer:

- `createCheckoutSession({ ref, amountMinor, currency, description, customerEmail, lang, returnUrl, notifyUrl })`
  → `{ redirect: { url, method } }`: a hosted payment page.
- `parseNotification({ rawBody, headers, query })` → a verified, normalized
  event `{ ref, providerTxnId, outcome: "paid" | "failed", amountMinor, currency, paymentMethodToken }`,
  or throws `InvalidNotification`.
- `capabilities`: `{ merchantInitiatedCharges, managedSubscriptions }`.
- `refundPayment({ providerTxnId, amountMinor, currency, idempotencyKey })`.
- Merchant mode: `chargeSavedPaymentMethod({ token, amountMinor, currency, idempotencyKey, description })`
  → `{ ok, providerTxnId, failureReason }` (throws if the outcome is unknown),
  and `lookupCharge({ idempotencyKey })` → that result or `null`.
- Provider mode: `createCheckoutSession` also gets `recurring: { amountMinor,
  currency, interval, startAt }`; notifications carry `providerSubscriptionId`;
  `cancelSubscription({ providerSubscriptionId, idempotencyKey })`.

Notifications arrive at `POST /api/payments/<provider>/notify`.

### Mock providers (the only ones today)

[`server/src/payments/mock.js`](../server/src/payments/mock.js): `mock`
(merchant mode, the default outside production) and `mock_managed` (provider
mode; set `PAYMENT_PROVIDER=mock_managed`). Both are refused in production. It serves a "TEST MODE" page with
three buttons (pay, pay but make later renewals fail, decline) and no card
fields; completing it sends a notification signed with `MOCK_PROVIDER_SECRET`,
processed exactly like a real one.

### A real provider later

Nothing is chosen. **Allpay** is one possible option to evaluate, not a
decision. Before choosing any provider, confirm that it supports: a hosted page,
signed (verifiable) server notifications, **tokenizing the card for
merchant-initiated charges** with an idempotency key, amounts in agorot/ILS,
and refunds via API, plus **either** tokenized merchant-initiated charges with
an idempotency key and a way to look a charge up by that key, **or** managed
subscriptions with signed renewal notifications and an API to cancel them.
Both modes are implemented and tested against the mocks; a real adapter only
has to map the provider's API onto the interface.

## Local testing

```powershell
cd server
npm run db:local      # Postgres on 127.0.0.1:5433 (first run creates it)
npm run dev           # API on :3000; set DEV_TOOLS=1 in server/.env
cd ..
npm run dev           # site on :8000
```

1. Take the quiz at http://localhost:8000/quiz, give an email, tick the box,
   pay on the TEST MODE page.
2. Log in with that email. The code is printed in the API console in
   development.
3. Move time and run billing (development only):

```powershell
# 4 days ahead and run billing: the reminder email
Invoke-RestMethod -Method Post http://localhost:3000/api/dev/clock -ContentType application/json -Body '{"advanceDays":4,"runBilling":true}'
# 3 more: the first ₪60 renewal
Invoke-RestMethod -Method Post http://localhost:3000/api/dev/clock -ContentType application/json -Body '{"advanceDays":3,"runBilling":true}'
# Emails queued for an address
Invoke-RestMethod "http://localhost:3000/api/dev/emails?to=you@example.com"
# Back to real time
Invoke-RestMethod -Method Post http://localhost:3000/api/dev/clock -ContentType application/json -Body '{"reset":true}'
```

Automated tests: `cd server; npm test` (their own throwaway database on port 5434).
