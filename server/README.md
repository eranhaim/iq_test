# IQSona API

Node (Hono) + Postgres. Handles login (one-time email codes), analytics events,
quiz attempts, subscriptions/payments and the `/admin` endpoints.

```
browser ── iqsona.com (Cloudflare Worker) ──/api/*──> api.iqsona.com (Caddy on VPS) ──> iqsona-api :8094 ──> iqsona-pg
                                                          ^
UPay payment notifications ───────────────────────────────┘  /api/payments/upay/ipn?key=...
```

## Local development

```sh
cd server
cp .env.example .env          # set ADMIN_EMAILS to your email
npm install
npm run db:up                 # Postgres in Docker on 127.0.0.1:5433
# or without Docker: npm run db:local (embedded Postgres, same URL)
npm run dev                   # API on :3000, migrations run on start
# in the repo root:
npm run dev                   # site on :8000, /api proxied to :3000
```

Without `RESEND_API_KEY`, login codes are printed in the API's log instead of emailed.

## Tests

```sh
npm test     # starts its own throwaway Postgres on 127.0.0.1:5434 (server/.test-pg)
```

Covers server-side scoring and answer validation, the paywall (no score for
non-members, in any response), result ownership and admin access.

## Production (VPS)

Lives in `/home/deploy/projects/iqsona` like the other projects on the box.

1. DNS: `A api.iqsona.com -> 64.176.175.97`, **DNS only** (grey cloud) so Caddy can get its certificate.
2. Copy `server/` there and create `.env` with every production key from `.env.example`.
3. `docker compose up -d --build`
4. Add to `/etc/caddy/Caddyfile` (back it up first), then `caddy validate` and `systemctl reload caddy`:
   ```
   api.iqsona.com {
   	header Strict-Transport-Security "max-age=31536000; includeSubDomains"
   	reverse_proxy 127.0.0.1:8094
   }
   ```
5. Cloudflare: `npx wrangler secret put PROXY_SECRET` (same value as the API's), then deploy the site.
6. UPay `ipnurl`: `https://api.iqsona.com/api/payments/upay/ipn?key=<UPAY_IPN_KEY>`

Database backups: `docker exec iqsona-pg pg_dump -U iqsona iqsona | gzip > iqsona-$(date +%F).sql.gz`

## Payments status

Billing (₪3 today, 7 days of premium, then ₪60/month) runs on the server
through a provider interface; the only provider is a local mock, which
production refuses. See [`docs/billing.md`](../docs/billing.md). The old UPay
endpoint still stores notifications as `unverified` and grants nothing.
