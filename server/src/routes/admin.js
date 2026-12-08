import { Hono } from "hono";
import { clock } from "../clock.js";
import { sql } from "../db.js";
import { requireAdmin } from "../middleware.js";

const TZ = "Asia/Jerusalem";

// SQL version of hasPremiumAccess() in billing/subscriptions.js, on the app clock.
const access = () => sql`(
  (s.status IN ('trialing', 'active') AND (s.current_period_end IS NULL OR s.current_period_end > ${clock.now()}))
  OR (s.status = 'canceled' AND s.current_period_end > ${clock.now()})
)`;

const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

export const admin = new Hono();
admin.use("*", requireAdmin);

admin.get("/overview", async (c) => {
  const days = clampInt(c.req.query("days"), 1, 365, 30);
  const since = sql`now() - make_interval(days => ${days})`;

  const [totals] = await sql`
    SELECT
      (SELECT coalesce(sum(amount_agorot), 0)::int FROM payments WHERE status = 'paid') AS "revenueAllTime",
      (SELECT coalesce(sum(amount_agorot), 0)::int FROM payments WHERE status = 'paid' AND created_at > ${since}) AS "revenueInRange",
      (SELECT count(*)::int FROM subscriptions s WHERE ${access()}) AS "activeMembers",
      (SELECT count(*)::int FROM subscriptions WHERE started_at > ${since}) AS "newSubscriptions",
      (SELECT count(*)::int FROM subscriptions WHERE canceled_at > ${since}) AS "cancellations",
      (SELECT count(*)::int FROM users) AS "usersAllTime",
      (SELECT count(*)::int FROM users WHERE created_at > ${since}) AS "newUsers",
      (SELECT count(*)::int FROM quiz_attempts WHERE created_at > ${since}) AS "quizzesCompleted",
      (SELECT count(DISTINCT lower(email))::int FROM quiz_attempts
         WHERE email IS NOT NULL AND created_at > ${since}) AS "emailsCollected",
      (SELECT count(*)::int FROM payments WHERE status = 'unverified') AS "unverifiedPayments"`;

  const monthlyRevenue = await sql`
    WITH months AS (
      SELECT generate_series(
        date_trunc('month', now() AT TIME ZONE ${TZ}) - interval '11 months',
        date_trunc('month', now() AT TIME ZONE ${TZ}),
        interval '1 month') AS month
    )
    SELECT to_char(m.month, 'YYYY-MM') AS month,
           coalesce(sum(p.amount_agorot), 0)::int AS agorot
    FROM months m
    LEFT JOIN payments p
      ON p.status = 'paid'
     AND date_trunc('month', p.created_at AT TIME ZONE ${TZ}) = m.month
    GROUP BY m.month ORDER BY m.month`;

  const daily = await sql`
    WITH d AS (
      SELECT generate_series(
        (now() AT TIME ZONE ${TZ})::date - (${days}::int - 1),
        (now() AT TIME ZONE ${TZ})::date,
        interval '1 day')::date AS day
    )
    SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
      (SELECT count(DISTINCT visitor_id)::int FROM events e
         WHERE e.name = 'page_view' AND (e.created_at AT TIME ZONE ${TZ})::date = d.day) AS visitors,
      (SELECT count(*)::int FROM users u
         WHERE (u.created_at AT TIME ZONE ${TZ})::date = d.day) AS signups,
      (SELECT count(*)::int FROM payments p
         WHERE p.status = 'paid' AND (p.created_at AT TIME ZONE ${TZ})::date = d.day) AS payments
    FROM d ORDER BY d.day`;

  // Each step counts distinct browsers, so the steps are comparable.
  const [funnel] = await sql`
    SELECT
      count(DISTINCT visitor_id) FILTER (WHERE name = 'page_view')::int      AS visited,
      count(DISTINCT visitor_id) FILTER (WHERE name = 'quiz_start')::int     AS "startedQuiz",
      count(DISTINCT visitor_id) FILTER (WHERE name = 'quiz_complete')::int  AS "finishedQuiz",
      count(DISTINCT visitor_id) FILTER (WHERE name = 'email_captured')::int AS "gaveEmail",
      count(DISTINCT visitor_id) FILTER (WHERE name = 'signup')::int         AS "signedUp",
      count(DISTINCT visitor_id) FILTER (WHERE name = 'checkout_start')::int AS "startedCheckout",
      count(DISTINCT visitor_id) FILTER (WHERE name = 'payment_success')::int AS paid
    FROM events WHERE created_at > ${since}`;

  return c.json({ days, totals, monthlyRevenue, daily, funnel });
});

admin.get("/users", async (c) => {
  const q = (c.req.query("q") || "").trim().toLowerCase();
  const limit = clampInt(c.req.query("limit"), 1, 200, 50);
  const offset = clampInt(c.req.query("offset"), 0, 1_000_000, 0);
  const filter = q ? sql`WHERE lower(u.email) LIKE ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"}` : sql``;

  const rows = await sql`
    SELECT u.id, u.email, u.name, u.role, u.lang, u.created_at, u.last_login_at,
           s.status AS sub_status, s.current_period_end,
           coalesce(${access()}, false) AS is_member,
           (SELECT coalesce(sum(amount_agorot), 0)::int FROM payments p
              WHERE p.user_id = u.id AND p.status = 'paid') AS paid_agorot,
           (SELECT count(*)::int FROM quiz_attempts a WHERE a.user_id = u.id) AS attempts,
           count(*) OVER ()::int AS total_count
    FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id
    ${filter}
    ORDER BY u.created_at DESC
    LIMIT ${limit} OFFSET ${offset}`;

  return c.json({
    total: rows[0]?.total_count ?? 0,
    users: rows.map(({ total_count, ...r }) => r),
  });
});

admin.get("/users/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
  const [user] = await sql`SELECT * FROM users WHERE id = ${id}`;
  if (!user) return c.json({ error: "not_found" }, 404);

  const [[subscription], payments, attempts, events] = await Promise.all([
    sql`SELECT s.*, ${access()} AS is_member FROM subscriptions s WHERE s.user_id = ${id}`,
    sql`SELECT id, provider, provider_txn_id, amount_agorot, currency, status, created_at
        FROM payments WHERE user_id = ${id} ORDER BY created_at DESC`,
    sql`SELECT id, correct, total, iq, duration_seconds, lang, created_at
        FROM quiz_attempts WHERE user_id = ${id} ORDER BY created_at DESC`,
    sql`SELECT name, path, props, country, created_at
        FROM events WHERE user_id = ${id} ORDER BY created_at DESC LIMIT 100`,
  ]);
  return c.json({ user, subscription: subscription ?? null, payments, attempts, events });
});

/**
 * Manually give or end membership: comps, refunds, testing, or fixing a
 * payment that didn't sync.
 */
admin.post("/users/:id/subscription", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
  const body = await c.req.json().catch(() => ({}));

  if (body.action === "grant") {
    const days = clampInt(body.days, 1, 3650, 30);
    const now = clock.now();
    // A paying member gets the days added and their next charge pushed back.
    // Anyone else gets a manual membership that is never charged.
    const [row] = await sql`
      INSERT INTO subscriptions (user_id, status, provider, current_period_end, started_at, updated_at)
      VALUES (${id}, 'active', 'manual', ${now}::timestamptz + make_interval(days => ${days}), ${now}, ${now})
      ON CONFLICT (user_id) DO UPDATE SET
        status = CASE WHEN subscriptions.next_charge_at IS NOT NULL
                       AND subscriptions.status IN ('trialing', 'active')
                      THEN subscriptions.status ELSE 'active' END,
        provider = CASE WHEN subscriptions.next_charge_at IS NOT NULL
                         AND subscriptions.status IN ('trialing', 'active')
                        THEN subscriptions.provider ELSE 'manual' END,
        next_charge_at = CASE WHEN subscriptions.status IN ('trialing', 'active')
                              THEN subscriptions.next_charge_at + make_interval(days => ${days}) END,
        current_period_end = greatest(subscriptions.current_period_end, ${now})
                             + make_interval(days => ${days}),
        cancel_at_period_end = CASE WHEN subscriptions.status IN ('trialing', 'active')
                                    THEN subscriptions.cancel_at_period_end ELSE false END,
        canceled_at = NULL, ended_at = NULL, updated_at = ${now}
      RETURNING *`;
    return c.json({ subscription: row });
  }

  if (body.action === "cancel") {
    // Ends access and all future charges immediately. Renewals are charged by
    // this server, so nothing has to be cancelled at the payment provider.
    const now = clock.now();
    const [row] = await sql`
      UPDATE subscriptions
      SET status = 'canceled', canceled_at = ${now}, ended_at = ${now}, current_period_end = ${now},
          next_charge_at = NULL, cancel_at_period_end = false, updated_at = ${now}
      WHERE user_id = ${id} RETURNING *`;
    return c.json({ subscription: row ?? null });
  }

  return c.json({ error: "invalid_action" }, 400);
});

/** Raw payment notifications, including unverified ones from UPay. */
admin.get("/payments", async (c) => {
  const status = c.req.query("status");
  const filter = status ? sql`WHERE p.status = ${status}` : sql``;
  const rows = await sql`
    SELECT p.*, u.email FROM payments p LEFT JOIN users u ON u.id = p.user_id
    ${filter} ORDER BY p.created_at DESC LIMIT 200`;
  return c.json({ payments: rows });
});
