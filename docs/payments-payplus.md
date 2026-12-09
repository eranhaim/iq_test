# PayPlus payments

PayPlus is the chosen provider. The adapter (`server/src/payments/payplus.js`)
is written only from PayPlus's published API documentation
(https://docs.payplus.co.il/en/payplus/latest/, read 2026-12-09). It has
**not** run against PayPlus: no credentials or terminal exist yet. It is tested
against a local stand-in (`server/test/payplus.test.js`, 21 tests).

## Status

| Part | Status |
|---|---|
| Hosted checkout (generateLink, server-to-server) | Implemented, simulated |
| Callback authentication (`hash` + `user-agent` headers) | Implemented, simulated |
| Server-side verification (`/Transactions/View`) | Implemented, simulated |
| Reconciliation of lost callbacks | Implemented, simulated |
| Token association (`/Token/List` for our own customer) | Implemented, **blocked until PayPlus confirms** |
| Renewals by token (`/Transactions/Charge`) | Implemented, **blocked until PayPlus confirms** |
| Refunds (`/Transactions/RefundByTransactionUID`) | Implemented, simulated |
| PayPlus-managed recurring (`/RecurringPayments/*`) | **Not used** (see below) |

Checkout stays closed (HTTP 503) until `PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1`,
because the consent promises a 60 ILS renewal that can't be charged without a
confirmed token flow.

## Flow

1. Checkout: the server creates a PayPlus customer (`/Customers/Add`) and a
   payment link (`/PaymentPages/generateLink`: amount 3.00, ILS,
   `charge_method` 1 = Charge (J4), `create_token` true, `customer.uid`,
   `more_info` = our checkout ref, callback and return URLs). The browser only
   receives the link. `page_request_uid` and `customer_uid` are kept on the
   checkout.
2. The buyer pays on PayPlus's page. Card data never reaches IQSona.
3. Signals that a payment may exist:
   - the callback `POST /api/payments/payplus/notify` (must carry a valid
     signature; otherwise refused with 400 and nothing is looked up);
   - the buyer's return `GET /api/payments/payplus/return?ref=…&transaction_uid=…`
     (unsigned, a hint only);
   - reconciliation in the billing job: checkouts pending 10 minutes to 2 days
     are looked up by customer and reference.
4. For any signal, the server fetches the transaction itself
   (`/Transactions/View`) and grants nothing unless **all** match the
   checkout stored on the server: status `000`, type `Charge`, amount, currency
   ILS, terminal, the PayPlus customer created for this checkout, `more_info`
   = ref; for a signed callback also `payment_request_uid` = this checkout's
   page request. Mismatches are refused and recorded as
   `payment_verification_failed` events. A transaction is recorded once
   (unique provider transaction id).
5. The renewal token is read from PayPlus (`/Token/List`) for this checkout's
   own customer and must match the paying card's last four digits; exactly one
   match is required. No token is ever taken from a request.
6. Renewals charge the token (`/Transactions/Charge`, `use_token`, the
   renewal key in `more_info_1`). Refunds use `RefundByTransactionUID`.

## Duplicate charges and ambiguous answers

PayPlus documents no idempotency key. So:
- A renewal whose answer is lost is **never sent again**. Later runs only look
  it up (`/Transactions/View` by customer and key). Found → settled. Not found
  for 24 hours → `renewal_needs_reconciliation` event for a person.
- A refund is attempted once (claimed in the database before the call). A
  lost answer → `refund_needs_reconciliation` event, never re-sent.
- No database transaction or lock is open during any PayPlus call.

## Why not PayPlus-managed recurring

`/RecurringPayments/Add` supports a delayed first charge (`start_date`,
`instant_first_payment: false`), which fits "60 ILS after 7 days". But it needs
the card token too (same open question), and the docs don't state the effect
of `DeleteRecurring` on future charges, whether a callback is sent for every
recurring charge, or how failed charges are retried. Cancellation must be
reliable, so merchant-initiated renewals (already built and tested) are used.
Only one mechanism exists per subscription (`billing_mode = 'merchant'`).

## Configuration (`server/.env`)

| Variable | From |
|---|---|
| `PAYMENT_PROVIDER=payplus` | — |
| `PAYPLUS_API_BASE` | `https://restapidev.payplus.co.il/api/v1.0` (staging) or `https://restapi.payplus.co.il/api/v1.0` (production). No default |
| `PAYPLUS_API_KEY`, `PAYPLUS_SECRET_KEY` | PayPlus account, API settings |
| `PAYPLUS_PAYMENT_PAGE_UID` | The payment page created in PayPlus |
| `PAYPLUS_TERMINAL_UID`, `PAYPLUS_CASHIER_UID` | PayPlus account |
| `PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1` | Only after the questions below are answered and tested in staging |

Production refuses to start with `PAYMENT_PROVIDER=payplus` and any missing
setting, and refuses any provider other than `payplus` (mocks included).

## Checklist for Eran and PayPlus

Before staging tests:
- [ ] Merchant approval by the credit card company; PayPlus account.
- [ ] Staging (restapidev) access: API key, secret key, terminal UID, cashier UID.
- [ ] A payment page (UID) for one-off charges, with **tokenization permission**
      (`create_token` requires it) and API permissions.
- [ ] Callback URL allowed: `https://api.iqsona.com/api/payments/payplus/notify`;
      return URL `https://api.iqsona.com/api/payments/payplus/return`.
- [ ] If PayPlus's API IP check is on, the API server's outgoing IP added to its
      allowlist (PayPlus guide "הוספת IP לרשימת White List").
- [ ] Sandbox test cards.

Questions PayPlus must answer (each blocks something):
1. After a hosted-page charge with `create_token: true` and `customer.uid`,
   is the token stored under that customer and returned by `/Token/List`?
   Is `token` there the value `/Transactions/Charge` expects?
2. How is a **declined** `/Transactions/Charge` reported (HTTP status,
   `results`, `status_code`)?
3. Does `/Transactions/View` with `more_info` match `more_info_1` set on a
   charge? Does `more_info` from generateLink appear as `more_info` in View?
4. Exact `transaction_type` values in View for a charge and a refund.
5. Callback: exact bytes signed (raw body?), method and content type, retry
   policy, and whether it is sent for every charge.
6. Refunds: idempotency, and how a lost refund answer can be checked.
7. `language_code` values for he, en, es, ru, it on the payment page.
8. Foreign-issued cards: what must be enabled; `card_foreign` meaning.
9. Whether `customer.email`/`customer_name` are required on token charges.

Before real payments:
- [ ] Every question above answered and the stand-in updated to match.
- [ ] Full flow on staging: 3 ILS, token, 60 ILS renewal (clock moved
      forward), decline, cancellation, refund, lost callback.
- [ ] Production keys set; `PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1`.
- [ ] Legal approval of the consent and renewal texts.
