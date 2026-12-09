# Tranzila payments

Provider chosen by the owner on 2026-12-09. The adapter is
`server/src/payments/tranzila.js`, written only from Tranzila's published
documentation (docs.tranzila.com, read 2026-12-09). It has **not** run
against Tranzila: it is tested against a local stand-in that follows the
documented API (`server/test/tranzila.test.js`).

## How a payment works

1. Checkout sends the buyer to Tranzila's hosted page (DirectNG,
   `https://directng.tranzila.com/<terminal>/iframenew.php`, POSTed form) with
   `tranmode=K`: the buyer enters the card **at Tranzila**, nothing is charged,
   Tranzila creates a card token (`TranzilaTK`). The legacy
   `direct.tranzila.com` page is not used (Tranzila ends its support on
   1 January 2027).
2. Tranzila sends the buyer back to `/api/payments/tranzila/return?ref=…` and,
   in parallel, to `/api/payments/tranzila/notify?ref=…`.
3. The server charges the checkout amount (3.00 ILS) **itself**, with the token,
   through the authenticated Transactions API
   (`POST https://api.tranzila.com/v1/transaction/credit_card/create`).
   Only that API answer marks the checkout paid.
4. Monthly renewals (60.00 ILS) charge the same token the same way. Refunds are
   API credits (`txn_type: "credit"` with the original transaction id and
   approval number).

Why this design: Tranzila's documentation describes no signature or other way
to verify a notify/return request, and no API to look up a transaction. Here a
forged callback can at most make the server charge a token that Tranzila issued
to our terminal, for the amount the server sets. It can never mark anything
paid.

## Duplicate charges

- Every charge sends the `DCdisable` user-defined field (checkout ref, or the
  renewal's idempotency key). Tranzila documents it as checked 24 hours back.
- The return URL and notify arriving together: the second charge carries the
  same `DCdisable` and is refused by Tranzila.
- A charge whose answer is lost (timeout, network) is treated as **unknown**:
  never marked paid or failed. Checkout: a `payment_outcome_unknown` event is
  recorded. Renewal: retried hourly with the same key; after 20 hours (inside
  Tranzila's 24-hour window) billing stops sending it and records
  `renewal_needs_reconciliation`. Both need a person to check my.tranzila and
  settle the payment.

## Configuration (`server/.env`)

| Variable | Purpose |
|---|---|
| `PAYMENT_PROVIDER=tranzila` | Use Tranzila for new checkouts |
| `TRANZILA_TERMINAL` | Terminal name for the hosted page |
| `TRANZILA_TOKEN_TERMINAL` | Optional: a separate terminal for API token charges, if Tranzila assigns one |
| `TRANZILA_APP_KEY`, `TRANZILA_SECRET` | API credentials (from Tranzila). Server only, never in the site |
| `TRANZILA_API_BASE`, `TRANZILA_DIRECT_BASE` | Defaults `https://api.tranzila.com`, `https://directng.tranzila.com`; tests point them at a local stand-in |

Production refuses to start with `PAYMENT_PROVIDER=tranzila` and missing
credentials.

## Terminal set-up in my.tranzila (owner)

- Token module enabled on the terminal (needed for `TranzilaTK`).
- Additional field 20 defined for `DCdisable` (Terminal Settings > Additional
  Fields for Transaction), as Tranzila's documentation requires.
- API application key and secret issued.

## To confirm with Tranzila before going live

Not in the documentation that was read; each is isolated in the adapter:

1. **Expiry field names** the hosted page sends back with the token. The
   adapter reads `expmonth`/`expyear` (or `expiry_month`/`expiry_year`). If
   neither arrives, the checkout fails safely with `token_without_expiry` and
   nothing is charged (`EXPIRY_FIELDS` in `tranzila.js`).
2. Whether the hosted page forwards our `?ref=` query string on the return and
   notify URLs (the ref is also in `pdesc` as a fallback).
3. That a token charge without CVV is allowed on the terminal.
4. The exact error for a `DCdisable` duplicate (the adapter treats any error
   without a card-processor answer as "unknown", which is the safe side).
5. Whether credits need anything besides `reference_txn_id` and
   `authorization_number` (for example a credit password).
6. A test terminal and test cards, to run the whole flow before real money.

## Not supported

- Provider-managed recurring billing ("My Billing" / standing orders): a paid
  module and a different model. Renewals are merchant-initiated only, so the
  two can never both run for one subscription.
- Automatic lookup of unknown outcomes (no documented API).
- Currencies other than ILS.
