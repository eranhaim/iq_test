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
- **Renewals**: the server charges the saved payment method (a provider token)
  when a renewal is due. There is no standing order at the provider, so
  **cancelling is purely on our side**: once `next_charge_at` is cleared, nothing
  can charge the buyer again.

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

- Every write that decides money runs in a transaction that locks the row
  (`SELECT … FOR UPDATE`): checkout for notifications, subscription for
  renewals and cancellation. The renewal loop takes rows with `SKIP LOCKED` and
  calls the provider inside the lock, so a cancellation either happens first
  (no charge) or after (it applies from the next period). Tested.
- Duplicate notifications: `payments` has a unique `(provider, provider_txn_id)`;
  a repeat is acknowledged and changes nothing. A *different* successful payment
  for an already-paid checkout, or by a buyer who already has premium, is
  stored with `needs_refund` for an admin.
- Renewal charges carry an idempotency key `renewal:<subscription>:<period>:<attempt>`.
  If the provider's answer is unknown (timeout), the charge is retried an hour
  later with the **same** key, so the provider can't charge twice.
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
- `chargeSavedPaymentMethod({ token, amountMinor, currency, idempotencyKey, description })`
  → `{ ok, providerTxnId, failureReason }`; throws if the outcome is unknown.

Notifications arrive at `POST /api/payments/<provider>/notify`.

### Mock provider (the only one today)

[`server/src/payments/mock.js`](../server/src/payments/mock.js). Used by default
outside production, refused in production. It serves a "TEST MODE" page with
three buttons (pay, pay but make later renewals fail, decline) and no card
fields; completing it sends a notification signed with `MOCK_PROVIDER_SECRET`,
processed exactly like a real one.

### A real provider later

Nothing is chosen. **Allpay** is one possible option to evaluate, not a
decision. Before choosing any provider, confirm that it supports: a hosted page,
signed (verifiable) server notifications, **tokenizing the card for
merchant-initiated charges** with an idempotency key, amounts in agorot/ILS,
and refunds via API. If a provider only offers its own standing orders instead
of tokens, cancellation must also cancel the order at the provider; the design
above would need that extra step.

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
