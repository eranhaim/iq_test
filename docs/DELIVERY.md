# IQSona: delivery and launch guide

_2026-12-09, branch `feature/iqsona-premium`. Nothing here is deployed._

This is the short operational guide. Background: [`HANDOFF.md`](../HANDOFF.md),
payments [`payments-payplus.md`](payments-payplus.md), billing
[`billing.md`](billing.md), security [`security.md`](security.md).

## 1. What is ready, what is not

| Part | State |
|---|---|
| Site, assessment, report, premium training, account, admin | Built and tested locally (server tests, Playwright, i18n, bundle scan) |
| Billing logic (intro, renewals, retries, cancellation, refunds, reconciliation) | Built and tested with the mock provider and a PayPlus stand-in |
| PayPlus adapter | Written from the public docs, **never run against PayPlus**. Checkout stays closed (503) until `PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1` |
| Resend email | Adapter written from the public docs, **never sent a real email**. Production uses it automatically |
| Translations | Complete in en, he, es, ru, it; es/ru/it (and new he text) need native review |

## 2. Environment (`server/.env` on the VPS)

Production refuses to start if a required value is missing, and refuses mock
payment providers.

| Variable | Required | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | yes | Used by compose for the database |
| `APP_SECRET` | yes | Long random; signs login codes. Changing it voids pending codes only |
| `ADMIN_EMAILS` | yes | Comma-separated admin accounts |
| `ASSESSMENT_CONTENT_HOST_DIR` | yes | Host folder with the private assessment content; compose mounts it read-only at `/content` |
| `RESEND_API_KEY` | yes | From Resend, with sending permission for the domain only |
| `EMAIL_FROM` | recommended | e.g. `IQSona <no-reply@iqsona.com>`; the domain must be verified in Resend |
| `PROXY_SECRET` | yes | Same value as the Cloudflare Worker secret |
| `PAYMENT_PROVIDER` | for payments | `payplus`, or empty (checkout answers 503) |
| `PAYPLUS_API_BASE` | with payplus | Staging `https://restapidev.payplus.co.il/api/v1.0`, production `https://restapi.payplus.co.il/api/v1.0` |
| `PAYPLUS_API_KEY`, `PAYPLUS_SECRET_KEY` | with payplus | From PayPlus; the secret also verifies callbacks |
| `PAYPLUS_PAYMENT_PAGE_UID`, `PAYPLUS_TERMINAL_UID`, `PAYPLUS_CASHIER_UID` | with payplus | From the PayPlus dashboard |
| `PAYPLUS_TOKEN_RENEWALS_CONFIRMED` | with payplus | `1` only after PayPlus confirms the token questions in `payments-payplus.md` |
| `SITE_URL`, `API_PUBLIC_URL` | optional | Defaults `https://iqsona.com`, `https://api.iqsona.com` |
| `BILLING_INTERVAL_MS` | optional | Default 5 minutes |
| `UPAY_IPN_KEY` | legacy | Old UPay endpoint only (stores, grants nothing) |

Never set in production: `DEV_TOOLS`, `LEGACY_QUIZ`, `MOCK_PROVIDER_SECRET`.

## 3. Deploy

API (VPS, folder `/home/deploy/projects/iqsona`; the server is shared, read
HANDOFF section 6 first):

1. Back up: `docker exec iqsona-pg pg_dump -U iqsona iqsona | gzip > iqsona-$(date +%F).sql.gz`, and test the restore on a copy.
2. Put the private content folder on the server (owner-only permissions) and set `ASSESSMENT_CONTENT_HOST_DIR`.
3. Copy the new `server/` files (never overwrite `.env`), then `docker compose up -d --build`.
4. Migrations 007, 008 and 009 run once at start (additive: new columns and tables, no data removed).
5. Check `curl https://api.iqsona.com/api/health` → `{"ok":true}` and `GET /api/assessment/status` → `available: true`.

Site (Cloudflare):

1. `npm ci && npm run build`
2. `ASSESSMENT_CONTENT_DIR=<private folder> npm run check:bundle` (must print OK)
3. `npx wrangler secret put PROXY_SECRET` (once), then `npx wrangler deploy`
4. `curl https://iqsona.com/api/health` must return JSON, not HTML.

## 4. Rollback

- Site: `npx wrangler rollback` (or redeploy the previous build).
- API: check out the previous commit's `server/`, `docker compose up -d --build`.
  The new migrations only add columns and tables, so the old code runs on the
  new schema. Restore the backup only if data was damaged.
- To stop **new** purchases at once: set `PAYMENT_PROVIDER=` (empty) and
  restart. Checkout answers 503. Renewals of existing members **continue**
  (each membership remembers its provider).
- There is no switch to pause renewals. Do **not** remove the PayPlus
  credentials while memberships exist: a membership due for renewal without
  a working provider is ended (`expired`), not paused.

## 5. PayPlus setup (owner with PayPlus)

1. Terminal with tokenization and merchant-initiated (J4) charges; foreign cards if wanted.
2. Staging credentials first. In the payment page settings the callback URL is
   `https://api.iqsona.com/api/payments/payplus/notify`; the return URL is set
   by the server per payment (`/api/payments/payplus/return`).
3. Get written answers to the questions in `payments-payplus.md` section "Questions for PayPlus".
4. Run the staging acceptance list (section 8) with PayPlus test cards, then set
   `PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1` on staging, then production.

## 6. Resend setup (owner)

1. Resend account; add the domain (a subdomain such as `mail.iqsona.com` keeps it apart from other mail).
2. Add exactly the DNS records Resend shows: SPF (TXT), DKIM (TXT/CNAME), and
   the MX record for bounces. In Cloudflare these must be **DNS only** (grey cloud).
3. After the domain shows "Verified", add DMARC: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:<owner address>`, tighten later.
4. Create an API key with sending access only; put it in `RESEND_API_KEY`.
5. Note: "accepted" in `email_outbox` means Resend accepted the message, not
   that it was delivered. Delivery webhooks are not built.

## 7. Operations

- Logs: `docker logs -f iqsona-api`. Logs hold no card data, codes, or email
  addresses from payment or mail errors.
- Watch for these log lines and admin events: `payment verification failed`,
  `payment outcome unknown`, `renewal_needs_reconciliation`,
  `refund_needs_reconciliation`. Each needs a person to check the PayPlus
  dashboard; the system never re-sends such a charge or refund.
- Emails that end `abandoned` in `email_outbox` were refused permanently
  (bad address or configuration).

## 8. Staging acceptance list (with PayPlus test mode)

1. New visitor: assessment in Hebrew on a phone, email, consent, pay 3 ILS,
   report unlocked, confirmation email received.
2. Same in English on desktop.
3. Declined card: no access, clear message, retry works.
4. Move the date (staging DB) past day 7: 60 ILS charged once, receipt email.
5. Failed renewal: past due, failure email, retries, then ends.
6. Cancel during the intro week: no charge on day 7, expiry email at the end.
7. Cancel and rejoin.
8. Refund from the admin panel; refund email.
9. Two browser tabs paying the same checkout: one payment only.
10. Check the PayPlus dashboard matches the admin payments page.

## 9. Who does what

| Owner | Task |
|---|---|
| Engineering | Review and merge the branch; deploy; run section 8 on staging |
| Eran | Approve the switch from "IQ score" to "reasoning assessment"; choose IP retention; review the logo (still a "Y" mark) and the "calculating" animation; provide server access |
| Eran + PayPlus | Terminal, credentials, answers to the token questions, foreign cards |
| Credit card company | Approval for recurring charges and foreign cards (via PayPlus) |
| Eran + Resend | Account, domain DNS, API key |
| Legal | Consent, renewal, cancellation, privacy and email texts in five languages |
| Native speakers | es, ru, it, he texts and the assessment items |
