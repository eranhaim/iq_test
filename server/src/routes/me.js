import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  cancelSubscription,
  hasPremiumAccess,
  publicSubscription,
} from "../billing/subscriptions.js";
import { clock } from "../clock.js";
import { config } from "../config.js";
import { sql } from "../db.js";
import { requireUser } from "../middleware.js";
import { scoreAnswers } from "../quiz/scoring.js";
import { recordEvent } from "./events.js";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const me = new Hono();

/**
 * The signed-in user, their subscription, and their latest viewable result.
 * A result is viewable when it was purchased (unlocked, owned for good) or
 * while the user has premium access. Everything else stays hidden.
 */
me.get("/", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ user: null });
  const now = clock.now();
  const [sub] = await sql`SELECT * FROM subscriptions WHERE user_id = ${user.id}`;
  const isMember = hasPremiumAccess(sub, now);
  const [latest] = await sql`
    SELECT id, kind, iq, correct, total, created_at, unlocked_at IS NOT NULL AS purchased
    FROM quiz_attempts
    WHERE user_id = ${user.id} AND (iq IS NOT NULL OR kind = 'reasoning')
      AND (unlocked_at IS NOT NULL OR ${isMember})
    ORDER BY created_at DESC LIMIT 1`;
  return c.json({
    user,
    subscription: publicSubscription(sub, now),
    isMember,
    latestResult: latest ?? null,
  });
});

const LANGS = new Set(["he", "en", "es", "ru", "it"]);

/** Saves the account's explicit language, or clears it (null = follow the browser). */
me.put("/language", requireUser, bodyLimit({ maxSize: 1024 }), async (c) => {
  const body = await c.req.json().catch(() => null);
  const lang = body?.lang ?? null;
  if (lang !== null && !LANGS.has(lang)) return c.json({ error: "invalid_lang" }, 400);
  await sql`UPDATE users SET preferred_lang = ${lang} WHERE id = ${c.get("user").id}`;
  return c.json({ preferredLang: lang });
});

/** The user's own payment history (charges that went through or were declined). */
me.get("/payments", requireUser, async (c) => {
  const rows = await sql`
    SELECT id, created_at, kind, amount_agorot AS amount_minor, currency, status, period_end
    FROM payments
    WHERE user_id = ${c.get("user").id} AND status IN ('paid', 'failed', 'refunded')
    ORDER BY created_at DESC LIMIT 100`;
  return c.json({ payments: rows });
});

/** Self-service cancellation. No further charges; access runs to the end of the paid period. */
me.post("/subscription/cancel", requireUser, async (c) => {
  const result = await cancelSubscription(c.get("user").id);
  if (result.error) return c.json({ error: result.error }, 404);
  return c.json({
    subscription: publicSubscription(result.subscription),
    alreadyCanceled: !!result.alreadyCanceled,
    // A renewal was already being charged; if it goes through it is refunded.
    chargeInProgress: !!result.chargeInProgress,
  });
});

/** At most this many saved attempts per browser (or account) per day. */
export const MAX_ATTEMPTS_PER_DAY = 10;

/**
 * Saves a finished quiz for this browser (and user, if signed in).
 *
 * The client sends only its answers. The server checks them against the
 * answer key and computes the score itself; any score fields in the body are
 * ignored. The response carries only the attempt id: the score is part of
 * what members pay for, so it is returned only by GET /api/me to members.
 */
me.post("/quiz-attempts", bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
  // The 40-question quiz is retired; new attempts use /api/assessment.
  if (!config.legacyQuiz) return c.json({ error: "legacy_assessment_retired" }, 410);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid_attempt" }, 400);

  const result = scoreAnswers(body.answers);
  if (!result.ok) return c.json({ error: result.error }, 400);

  const duration =
    Number.isInteger(body.durationSeconds) &&
    body.durationSeconds >= 0 &&
    body.durationSeconds <= 24 * 60 * 60
      ? body.durationSeconds
      : null;
  const lang = typeof body.lang === "string" ? body.lang.slice(0, 5) : null;
  const user = c.get("user");
  const visitorId = c.get("visitorId");

  // Limits resubmitting to probe the key (a member could otherwise change one
  // answer at a time and watch the score).
  const [{ recent }] = await sql`
    SELECT count(*)::int AS recent FROM quiz_attempts
    WHERE created_at > now() - interval '1 day'
      AND (visitor_id = ${visitorId} OR (${user?.id ?? null}::uuid IS NOT NULL AND user_id = ${user?.id ?? null}))`;
  if (recent >= MAX_ATTEMPTS_PER_DAY) return c.json({ error: "rate_limited" }, 429);

  const { answers, correct, total, iq } = result;
  const [row] = await sql`
    INSERT INTO quiz_attempts (visitor_id, user_id, answers, correct, total, duration_seconds, lang, iq, email)
    VALUES (${visitorId}, ${user?.id ?? null}, ${sql.json(answers)},
            ${correct}, ${total}, ${duration}, ${lang}, ${iq}, ${user?.email ?? null})
    RETURNING id`;
  await recordEvent(c, "quiz_complete", { props: { attemptId: row.id, duration } });
  return c.json({ id: row.id });
});

/** The email a visitor gives after the quiz ("where should we send it?"). */
me.post("/quiz-attempts/:id/email", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return c.json({ error: "invalid_email" }, 400);
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);

  const updated = await sql`
    UPDATE quiz_attempts SET email = ${email}
    WHERE id = ${id} AND visitor_id = ${c.get("visitorId")}
    RETURNING id`;
  if (updated.length === 0) return c.json({ error: "not_found" }, 404);
  await recordEvent(c, "email_captured", { props: { attemptId: id } });
  return c.json({ ok: true });
});
