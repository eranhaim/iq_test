# Launch checklist

Nothing on this branch is deployed. Steps and owners: [`DELIVERY.md`](DELIVERY.md).

## Blockers
- [ ] Merge `feature/iqsona-premium` into `main` after review (not done by Claude).
- [ ] Owner approves the switch from an IQ score to a reasoning assessment (no score, percentile or ranking).
- [ ] PayPlus: terminal with tokens and J4 charges, staging and production credentials, written answers to the questions in `payments-payplus.md`; then `PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1`.
- [ ] Staging run of the acceptance list in `DELIVERY.md` section 8 with PayPlus test cards.
- [ ] Resend: domain verified (SPF, DKIM, MX; DMARC after), key in `RESEND_API_KEY`, `EMAIL_FROM` on that domain. One real test email to an owner address on staging.
- [ ] Private assessment content on the server, outside the repo; `ASSESSMENT_CONTENT_HOST_DIR` set; `GET /api/assessment/status` → `available: true`.
- [ ] Legal review of consent, renewal, cancellation, privacy and email texts in five languages; bump `PLAN.termsVersion` after any change.
- [ ] Native-speaker review of es, ru, it, he texts and the assessment items (`translation-review.md`).
- [ ] Production `.env` complete (`DELIVERY.md` section 2); `PROXY_SECRET` also as a Worker secret.
- [ ] Backup tested; migrations 007–009 run against a restored copy first.
- [ ] Deploy site and API; `curl https://iqsona.com/api/health` returns JSON.

## Before go-live checks
- [ ] `cd server && npm test` (214), `npm run test:e2e` (8), `npm run check:i18n -- --strict`, `npm run check:bundle`, `npm run test:scripts`, `npm audit`.
- [ ] Firefox and Safari (WebKit) checked by hand: automated runs used Chromium only.
- [ ] IP retention decided (`security.md`).
- [ ] Cloudflare rate limiting on `/api/auth/*`; a Content-Security-Policy header.

## Product decisions still open
- Pilot and psychometric validation of the assessment.
- Logo mark (still a "Y" from the old name).
- Keep showing legacy IQ results on the account page?
- `www.iqsona.com` DNS.
