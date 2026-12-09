# IQSona / yourIQ – Project handoff

_Last updated: 2026-12-08_

This document is for the next developer (or coding agent) who picks up this
project. Read sections 1–3 first: they say what exists, what is live and what
to do next. The rest is reference.

---

## 1. What this project is

An online IQ test sold as a paid funnel:

1. **Home page** (`/`): marketing page with pricing and FAQ. (Unverified reviews, statistics, press logos and celebrity comparisons were removed in Sprint 2. In Sprint 3 the certificate and "cognitive blueprint" sections were removed, and the percentile, normal-distribution and training claims were rewritten to match the product.)
2. **Quiz** (`/quiz`): 40 timed questions plus memory and "milestone" screens.
3. **Post-quiz funnel**: "calculating" animation → email capture → checkout screen with full terms and an explicit consent box.
4. **Checkout**: ₪3 today (IQ result + 7 days of premium), then ₪60/month until cancelled. Runs through a provider-independent interface; today only a **local mock provider** exists. See [`docs/billing.md`](docs/billing.md).
5. **Account** (`/account`): the purchased result, membership state, next charge, payment history, self-service cancellation.
6. **Admin panel** (`/admin`): revenue, funnel, users, payments, manual membership grants.
7. **Premium training** (`/train`): seven training games with five levels each, a daily three-game workout, progress per game and five strategy articles. Members only. See [`docs/premium.md`](docs/premium.md).

Two names are in use:

- **yourIQ**: the brand shown to visitors (logo text, page titles, quiz).
- **IQSona**: the domain (`iqsona.com`), the API, the Cloudflare project and the Docker stack.

Languages: English (default, written in the source), Hebrew (RTL), Spanish, Russian, Italian.

---

## 2. Current status (checked 2026-12-08)

| Part | State |
|---|---|
| API at `https://api.iqsona.com` | **Live.** `/api/health` returns `{"ok":true}`, `/api/me` answers. Runs on the VPS in Docker (`iqsona-api` + `iqsona-pg`). |
| Site at `https://iqsona.com` | **Live, but an old build.** The deployed bundle has no `/api` calls, so login, the post-quiz funnel, checkout, account and admin are **not live**. `/api/*` on iqsona.com is not routed to the API (a `POST /api/events` returns 405). |
| `https://www.iqsona.com` | Did not respond during the check. Probably no DNS record or route. |
| GitHub | Commits `f7ba74c` (API, accounts, admin, funnel) and `619683b` (port 8094) were only on a local machine until 2026-12-08. They reach GitHub together with this document. |
| Premium training | Branch `feature/iqsona-premium`, not deployed: seven games scored on the server, daily workouts, progress, Learn, in all five languages (es/ru/it pending native review). See [`docs/premium.md`](docs/premium.md). |
| Reasoning assessment | Branch `feature/iqsona-premium`, not deployed: 60 questions in six areas replace the legacy IQ quiz for new attempts; content is private (`ASSESSMENT_CONTENT_DIR`), scored on the server, report behind the paywall, no IQ number. See [`docs/assessment.md`](docs/assessment.md). |
| Languages | All five languages complete for the site and emails; language chosen from account, saved choice, browser, then English. Review list: [`docs/translation-review.md`](docs/translation-review.md). |
| Launch | See [`docs/launch-checklist.md`](docs/launch-checklist.md). |
| Payments | Sprint 2 (branch `feature/iqsona-premium`, not deployed): full billing on the server (checkout, verified notifications, 7-day intro, monthly renewals, retries, cancellation, emails queued in `email_outbox`) with a **mock provider only**. No real provider is chosen. Production refuses `PAYMENT_PROVIDER=mock`, so checkout there answers 503 until one is integrated. The old UPay notification endpoint still stores notifications as `unverified`. |
| Email login | The API runs with `NODE_ENV=production`, which refuses to start without `RESEND_API_KEY`, so a key is set. Not checked: that the key works and that the `iqsona.com` sending domain is verified in Resend. |
| Not checked from here | Which keys the production `server/.env` on the VPS has (`PAYMENT_PROVIDER`, `UPAY_IPN_KEY`, `PROXY_SECRET`, `ADMIN_EMAILS`), and whether the Cloudflare Worker has the `PROXY_SECRET` secret. |

---

## 3. Next steps (in priority order)

1. **Get the code onto `main` on GitHub** (merge the pull request that carries this file).
2. **Check the production `.env` on the VPS** (`/home/deploy/projects/iqsona/.env`). It needs every production key listed in [`server/.env.example`](server/.env.example). See section 7.
3. **Deploy the current site to Cloudflare**:
   ```sh
   npm ci
   npm run build
   npx wrangler secret put PROXY_SECRET   # same value as PROXY_SECRET in the VPS .env
   npx wrangler deploy
   ```
   Then confirm the Worker proxies the API:
   ```sh
   curl https://iqsona.com/api/health    # must return {"ok":true}, not HTML
   ```
   If a Cloudflare Git integration (Workers Builds) is connected to this repo, a push to `main` may deploy by itself. Check the Cloudflare dashboard before you deploy by hand.
4. **Test the full flow locally** with the mock provider (see [`docs/billing.md`](docs/billing.md)), then in production once a real provider exists. Sign in with an address in `ADMIN_EMAILS` and open `/admin`.
5. **Choose and integrate a real payment provider** behind the interface in [`server/src/payments/index.js`](server/src/payments/index.js) (Allpay is one option to evaluate; UPay is not required). It must support signed notifications and tokenized merchant-initiated charges; see [`docs/billing.md`](docs/billing.md).
6. **Fix `www.iqsona.com`** (DNS record or redirect to the apex).
7. Smaller items in section 9.

---

## 4. Architecture

```
browser ── iqsona.com (Cloudflare Worker + static assets)
              │  static files from dist/ (SPA fallback to index.html)
              │  /api/* ──► api.iqsona.com (Caddy on the VPS, TLS)
              │                 └─► 127.0.0.1:8094 ─► iqsona-api (Node 22, Hono) ─► iqsona-pg (Postgres 16)
              │
UPay ── payment notifications ──► https://api.iqsona.com/api/payments/upay/ipn?key=<UPAY_IPN_KEY>
```

- The browser only talks to `iqsona.com`. The Worker forwards `/api/*`, so cookies are same-origin and there is no CORS.
- The Worker adds `x-client-ip`, `x-client-country` and `x-proxy-secret`. The API trusts the IP/country headers only when the secret matches.

### Repository layout

| Path | What it is |
|---|---|
| `index.html`, `src/` | React 19 + React Router 7 site, built with Vite 8. |
| `src/pages/` | `Home`, `Quiz`, `Login`, `Account`, `CheckoutReturn`, `NotFound`. |
| `src/components/home/` | Home page sections. |
| `src/components/quiz/` | One component per quiz screen type. |
| `src/components/results/` | Post-quiz funnel (`PostQuiz.jsx` drives the stages). |
| `src/premium/` | Premium training area (`/train`). Lazy-loaded. See [`docs/premium.md`](docs/premium.md). |
| `src/admin/` | Admin panel. Lazy-loaded, only fetched on `/admin`. English only. |
| `src/quiz/quizData.js` | All quiz content. No correct answers (those are server-only). |
| `src/billing/plan.js` | Fetches the plan from the API; money and date formatting. |
| `src/lang/*.json` | Translations (`he`, `es`, `ru`, `it`). English is the fallback text in the source. |
| `src/i18n/I18nProvider.jsx` | Language from the URL prefix, RTL switch, `t(key, fallback)`. |
| `src/api.js` | `api()` fetch helper and `track()` analytics helper. |
| `public/assets/` | Logo, portraits, press logos, quiz SVG art. |
| `worker/index.js`, `wrangler.jsonc` | Cloudflare Worker: static assets + `/api` proxy. |
| `server/` | The API (Hono + `postgres`), Dockerfile, compose files, SQL migrations. See [`server/README.md`](server/README.md). |
| `server.js` | Old Node static server (`npm start`). Not used in production. |

---

## 5. Local development

Requirements: Node 22 (see `.node-version`), Docker (for the dev database).

```sh
# API
cd server
cp .env.example .env        # put your email in ADMIN_EMAILS
npm install
npm run db:up               # Postgres in Docker on 127.0.0.1:5433
# or, without Docker:
npm run db:local            # embedded Postgres 16 on 127.0.0.1:5433 (keep it running)
npm run dev                 # API on :3000; migrations run on start

# Site (second terminal, repo root)
npm install
npm run dev                 # http://localhost:8000, /api proxied to :3000
```

- Without `RESEND_API_KEY`, login codes are printed in the API log instead of emailed.
- Payments use the local mock provider (no real money). `DEV_TOOLS=1` in `server/.env` adds `/api/dev/clock` to move time forward and run renewals; see [`docs/billing.md`](docs/billing.md).
- `npm run build` writes `dist/`; `npm run preview` serves it.

Tests: `cd server && npm test` (Node test runner; starts its own throwaway Postgres on 127.0.0.1:5434, data in `server/.test-pg`). They cover scoring, answer validation, the paywall, result ownership, admin access, and billing (payments, notifications, renewals, cancellation, concurrency). There is no linter config and no CI yet.

If the repo is in a OneDrive folder, Vite's file watcher can miss edits. If the site shows old code, restart `npm run dev`.

---

## 6. Deployment

### Site (Cloudflare)

- Worker name `iqsona` ([`wrangler.jsonc`](wrangler.jsonc)). Static assets from `./dist` with SPA fallback; only `/api/*` runs the Worker code.
- `vars.API_ORIGIN = https://api.iqsona.com`.
- Secret `PROXY_SECRET` (set with `npx wrangler secret put PROXY_SECRET`). Must equal `PROXY_SECRET` in the API's `.env`.
- Deploy: `npm run build && npx wrangler deploy`.

### API (VPS)

- Folder on the server: `/home/deploy/projects/iqsona` (contents of `server/` plus the production `.env`).
- Stack: [`server/docker-compose.yml`](server/docker-compose.yml): `iqsona-api` on `127.0.0.1:8094`, `iqsona-pg` with the `pgdata` volume.
- Caddy (system service, owns ports 80/443) routes `api.iqsona.com` to `127.0.0.1:8094`.
- DNS: `api.iqsona.com` is an A record to the VPS, **DNS only** (grey cloud) so Caddy can get its certificate.
- Update the API: copy the changed `server/` files (never overwrite `.env`), then `docker compose up -d --build` in the folder. Migrations in `server/migrations/` run automatically at start, in filename order, once each (`schema_migrations` table).
- Backup: `docker exec iqsona-pg pg_dump -U iqsona iqsona | gzip > iqsona-$(date +%F).sql.gz`
- Logs: `docker logs -f iqsona-api`

### The VPS is shared – read this before you touch it

The server also runs several other, unrelated live projects. A mistake there takes down other sites.

- Do not stop, remove or change containers, volumes, networks or files that are not `iqsona-*`.
- Do not run a global `docker system prune` / `docker volume prune`.
- Before a Caddyfile change: back it up as `/etc/caddy/Caddyfile.pre-<change>-<UTC timestamp>`, run `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`, then `systemctl reload caddy`.
- Bind container ports to `127.0.0.1` only (Docker bypasses the firewall). Never publish on 80/443.
- Ports get taken by other projects: 8093 was taken, which is why IQSona uses 8094. Check `ss -ltn` before you pick a port.
- The disk was above 80% full in November 2026.
- Server access: ask the project owner. No credentials are in this repo.

---

## 7. Configuration

### API environment (`server/.env`)

| Variable | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | always | Set by compose in production. |
| `POSTGRES_PASSWORD` | prod | Database password (compose uses it). |
| `APP_SECRET` | prod | HMAC key for login codes. Long and random. |
| `ADMIN_EMAILS` | always | Comma-separated. These accounts get `admin` at each login; removing an address demotes it at its next login. |
| `RESEND_API_KEY` | prod | Email sending. The API will not start in production without it. |
| `EMAIL_FROM` | optional | Default `IQSona <login@iqsona.com>`. |
| `PROXY_SECRET` | prod | Shared with the Cloudflare Worker. Without it, client IP is the `x-forwarded-for` value and country is empty. |
| `PAYMENT_PROVIDER` | for checkout | Default `mock` outside production, empty in production (checkout 503). `mock` is refused in production. |
| `MOCK_PROVIDER_SECRET` | dev | Signs mock notifications. Has a dev default. |
| `DEV_TOOLS` | dev | `1` mounts `/api/dev/*` (clock, billing run, email outbox). Ignored in production. |
| `BILLING_INTERVAL_MS` | optional | How often renewals and reminders run. Default 5 minutes. |
| `UPAY_IPN_KEY` | legacy | Secret for the old UPay notification URL (`?key=`). |
| `SITE_URL`, `API_PUBLIC_URL` | optional | Defaults `https://iqsona.com`, `https://api.iqsona.com` (`http://localhost:8000` outside production). Used for provider return and notification URLs. |

### Site

- Prices are only in [`server/src/billing/plan.js`](server/src/billing/plan.js); the site reads them from `GET /api/billing/plan`. Changing the consent wording or terms means bumping `PLAN.termsVersion`.
- `wrangler.jsonc`: see section 6.

---

## 8. How the main parts work

### Quiz

- Content and order: [`src/quiz/quizData.js`](src/quiz/quizData.js). Step types: `memorize`, `question` (plain choice, Likert, picture, number grid), `digits` (flash a sequence), `milestone` (encouragement screen).
- **Scoring is server-only.** The answer key is [`server/src/quiz/answerKey.js`](server/src/quiz/answerKey.js); the site never sees it. A question is scored only when its `correct` there is not `null`. Likert questions, age (`q39`), education (`q40`) and `q36` are not scored. Adding or reordering questions or options means editing both files; `npm test` checks that they agree.
- Picture art convention: `public/assets/quiz/<id>/question.svg` and `option-1.svg` … `option-6.svg`. A placeholder shows when the files are missing.
- Translations: `quiz.<id>.text` and `quiz.<id>.o<optionIndex>` in `src/lang/*.json`.
- IQ estimate: `85 + 65 × (correct / scored)`, rounded (0% → 85, 100% → 150), only in [`server/src/iq.js`](server/src/iq.js). It is **not** a normed or validated IQ scale: see [`docs/scoring.md`](docs/scoring.md) for its limitations.

### Post-quiz funnel and checkout

- [`src/components/results/PostQuiz.jsx`](src/components/results/PostQuiz.jsx) runs the stages `calculating → email → offer` (the offer stage is [`Checkout.jsx`](src/components/results/Checkout.jsx)). State is kept in `sessionStorage` (`yourIQ.postQuiz`) for 1 hour so a refresh resumes.
- The attempt is saved once: `POST /api/me/quiz-attempts` with `{ answers, durationSeconds, lang }`. The server validates the sheet (every question, valid option indexes), scores it, and returns only `id`. At most 10 attempts per browser or account per day. The browser keeps no score: `sessionStorage` holds the stage, the answers until saved, then only the attempt id and email. The email goes to `POST /api/me/quiz-attempts/:id/email`.
- Pay: `POST /api/checkout { attemptId, lang, consent: { accepted, termsVersion } }` creates a `checkouts` row (reference like `IQ-7F3K9QX2`, prices and consent record) and returns the provider's hosted-page `redirect`.
- The provider returns the buyer to `/<lang>/checkout/return?ref=<ref>`, which polls `GET /api/checkout/:ref` (same browser or owner only). Only a verified notification marks it paid. Details: [`docs/billing.md`](docs/billing.md).

### Accounts and sessions

- Passwordless: `POST /api/auth/request-code` emails a 6-digit code, `POST /api/auth/verify` signs in. Codes: 10-minute life, 5 tries, at most 5 per email and 20 per IP per hour. Only an HMAC of the code is stored.
- Cookies: `sid` (session, 30 days, only its SHA-256 is stored) and `vid` (anonymous visitor id, 1 year).
- At sign-in, the visitor's earlier events and quiz attempts **from the same browser** are linked to the account. Never by email: anyone can type someone else's email after a quiz.
- `GET /api/me` returns the user, the subscription, `isMember`, and `latestResult` only if that attempt was bought or the user has premium now.
- Premium rule (`hasPremiumAccess` in `server/src/billing/subscriptions.js`, SQL copy `access()` in `server/src/routes/admin.js`): `trialing`/`active` until `current_period_end` (or with no end), `canceled` until `current_period_end`. `past_due` has no premium.

### Analytics

- One `events` table. The browser may send only `page_view`, `quiz_start`, `pricing_view`, `funnel_step` (`POST /api/events`). The server records `signup`, `login`, `quiz_complete`, `email_captured`, `checkout_start`.
- The admin funnel counts distinct visitors per step, including `payment_success` (recorded on a verified payment).
- Admin dates use the `Asia/Jerusalem` time zone.

### Admin panel

- `/admin` (needs a signed-in user with role `admin`). Pages: Overview (revenue, members, signups, funnel, daily chart), Users (search, detail with payments, attempts and events), Payments (raw provider notifications).
- On a user page an admin can **grant** N days of membership (extends a paying member's period and postpones their next charge) or **end access now** (no more charges, no refund).

### Internationalization

- URL prefix picks the language: `/`, `/he/…`, `/es/…`, `/ru/…`, `/it/…`. Hebrew switches the page to RTL.
- `t(key, englishFallback)`: missing keys show the English text, so a new string works before it is translated.
- Login and billing emails exist in all five languages. The UPay page language is `HE` or `EN` only.
- Language preference: `users.preferred_lang` (account) beats `localStorage` `iqsona.lang`, then `Accept-Language`; only an unprefixed first visit is redirected. Run `npm run check:i18n -- --strict`.

### Database

Schema in [`server/migrations/`](server/migrations/): `users`, `login_codes`, `sessions`, `events`, `quiz_attempts`, `subscriptions` (one row per user), `payments` (initial and renewal payments, plus old unverified UPay notifications), `checkouts`, `email_outbox` (queued emails; nothing sends them yet), and for premium training `game_levels`, `workouts`, `workout_items`, `game_rounds`. Add a change as a new numbered file (`003_….sql`); never edit an applied one.

---

## 9. Known issues and gaps

- **No real payment provider.** Billing works end to end with the mock only. Choosing and integrating one (Allpay is one option to evaluate) is the next payment step; see `docs/billing.md` for what it must support.
- **Emails have no real transport.** `email_outbox` tracks queued/sending/accepted/failed/abandoned and `server/src/email/delivery.js` retries with backoff, but only a mock transport exists (runs outside production). Production emails stay `queued` until a real transport is added.
- **Premium training: open decisions** (from the spec): calibrate the five levels with pilot data, decide the puzzle pool size, confirm what stays accessible after premium ends (today: history readable, play locked), and match the palette and fonts to real brand assets. Spanish, Russian and Italian premium translations are missing. See [`docs/premium.md`](docs/premium.md).
- **`q36`** has no art and no correct answer; it shows a placeholder and is not scored.
- **"Memorize this number"** step (`number1`, digits 4-7-2-6) is shown, but nothing asks for it later. (The second word, "Elephant", is asked in the calculating screen.)
- **The old answer key is public** (git history and old bundles). New attempts use the private reasoning assessment instead; the legacy endpoint answers 410. Old IQ attempts stay stored and are shown as from the earlier version.
- **The "calculating" screen** is a timed animation, not real work; the owner should decide whether to keep it.
- **`www.iqsona.com`** did not respond.
- No lint or CI yet. Tests: `cd server && npm test` (189), `npm run test:e2e` (7 Playwright tests on a throwaway backend).

---

## 10. Quick checks

```sh
curl https://api.iqsona.com/api/health     # API + database up -> {"ok":true}
curl https://iqsona.com/api/health         # Worker proxy up  -> {"ok":true} (HTML means the old build is live)
curl https://api.iqsona.com/api/me         # -> {"user":null} when not signed in
```

Related docs: [`server/README.md`](server/README.md) (API setup and deploy steps), [`server/.env.example`](server/.env.example).
