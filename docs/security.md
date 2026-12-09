# Security review (2026-12-09, final mission)

Scope: local development environment only, synthetic users and throwaway
databases. No production system was accessed.

## Checked and in place

| Area | State |
|---|---|
| Login codes (OTP) | 6 digits, only an HMAC stored, constant-time comparison, 10-minute life, 5 tries per code, at most 5 codes per email and 20 per IP per hour |
| Sessions | Random token in an HttpOnly, SameSite=Lax cookie (Secure in production); only its SHA-256 is stored; logout deletes it server-side |
| CSRF | Non-GET requests from another origin are refused (403 `cross_origin`); payment callbacks are mounted before this check and authenticate themselves |
| Caching | API responses are `no-store`, `nosniff`, `Referrer-Policy: no-referrer` |
| Authorization | Reports: signed-in owner plus purchase or membership. Admin: every `/api/admin/*` route behind `requireAdmin`. Cross-account tests exist for attempts, reports, checkouts and premium |
| Assessment confidentiality | Content outside the repository; only the current item is sent; `check:bundle` scans the built site for item ids, prompts, choices and solutions (regression test: `npm run test:scripts`); the branch history was scanned separately on 2026-12-09 |
| Scores | The server ignores scores from the browser; the legacy endpoint answers 410 |
| Payments | No callback alone grants anything: every payment is fetched from the provider and checked against the stored checkout (see `docs/payments-payplus.md`). No card data or CVV is stored. No database lock is held during a provider call |
| Duplicate charges | Unique provider transaction ids; renewals and refunds without provider idempotency are never re-sent |
| XSS | React escaping; no `dangerouslySetInnerHTML`; email HTML is escaped |
| Dependencies | `npm audit`: 0 vulnerabilities (site and server, 2026-12-09) |
| Secrets | None in the repository; production refuses to start without its keys and refuses mock providers |

## Fixed in this mission

- The Tranzila adapter let an unauthenticated callback trigger a charge and
  bind a token. It was removed.
- The generic error handler printed whole error objects (which can carry
  query parameters such as emails). It now logs only message and stack.
- Login-code emails can no longer be sent outside production, even if a key
  is set locally.
- Email-provider errors log only the status and error type, never addresses.

## IP addresses: what is stored, where, why

| Where | Why | Notes |
|---|---|---|
| `login_codes.ip` | Rate limiting of login codes per IP | Needed for the limit; old rows are never purged |
| `sessions.ip` | Recorded at sign-in | Not used by any feature: a candidate for removal |
| `checkouts.consent_ip` | Evidence of the recurring-payment consent | Keep as long as legally needed |
| `payments.raw` for old UPay notifications | Legacy logging | Old endpoint only stores, grants nothing |

The client IP comes from the Cloudflare Worker header only when
`PROXY_SECRET` matches; otherwise from `x-forwarded-for`. Language detection
stores no IP or location. **Owner decision needed:** a retention period
(for example purge login codes after 30 days, drop `sessions.ip`), to be
agreed with legal advice. Nothing was deleted in this mission.

## Remaining risks

- Rate limits are per process in the database, not at the edge; Cloudflare
  rate limiting in front of `/api/auth/*` is recommended.
- No Content-Security-Policy header on the site yet (set it at Cloudflare).
- The admin panel relies on `ADMIN_EMAILS`; keep that list short.
