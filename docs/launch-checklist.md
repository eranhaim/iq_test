# Launch checklist

Nothing on this branch is deployed. Each item needs the owner.

## Blockers
- [ ] Merge `feature/iqsona-premium` into `main` after review (not done by Claude).
- [ ] Put the private assessment content on the server, outside the repo, read-only; set `ASSESSMENT_CONTENT_DIR`. Check `GET /api/assessment/status` → `available: true`.
- [ ] Choose a payment provider (Allpay is a candidate, Tranzila a fallback) and implement it behind `server/src/payments/index.js` from its real documentation: signed notifications, tokenized or provider-managed renewals (never both for one subscription), refunds. Production refuses the mock.
- [ ] Implement a real email transport for `server/src/email/delivery.js` (e.g. Resend) and run `deliverDue` in production; today production emails stay `queued`. Verify the sending domain.
- [ ] Legal review of consent, renewal, cancellation and email texts in all five languages (`docs/translation-review.md`); bump `PLAN.termsVersion` after any change.
- [ ] Native-speaker review of es, ru, it (and new he) texts and of the assessment items.
- [ ] Production `.env` on the VPS: every key in `server/.env.example`; `PROXY_SECRET` also as a Worker secret.
- [ ] Run migrations 007 and 008 against a **backup-tested** copy first.
- [ ] Deploy the site build (`npm run build`, then `npm run check:bundle` with the private folder set) and the API image.

## Before go-live checks
- [ ] `cd server && npm test` (189 tests), `npm run test:e2e` (7 browser tests), `npm run check:i18n -- --strict`, `npm run check:bundle`.
- [ ] End-to-end on staging with the real provider's test mode: 3 ILS intro, 7-day reminder, 60 ILS renewal, failure and retry, cancellation, refund on cancel/charge race.
- [ ] `curl https://iqsona.com/api/health` returns JSON.
- [ ] Decide on IP retention (sessions, consent records, UPay logs store IPs today).
- [ ] Decide whether to keep showing legacy IQ results on the account page.

## Product decisions still open
- Pilot and psychometric validation of the assessment before any claim beyond "pending validation".
- Expiry email when a canceled subscription reaches its period end (not built).
- `www.iqsona.com` DNS.
