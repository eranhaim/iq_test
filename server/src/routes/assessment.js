import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getBank, DOMAINS } from "../assessment/content.js";
import { choiceOrders, exposureMs, exposureProblem, isMemory, itemOrder, publicStep, score } from "../assessment/flow.js";
import { hasPremiumAccess } from "../billing/subscriptions.js";
import { clock } from "../clock.js";
import { sql } from "../db.js";
import { recordEvent } from "./events.js";

/**
 * The reasoning assessment. A session belongs to the browser that started it
 * (visitor cookie) and, once signed in, to the account. Every step is checked
 * on the server: the current item only, the first answer counts, memory
 * stimuli are released once and only at their exposure step, and the score
 * is computed here when the last item is done.
 */
export const assessment = new Hono();
assessment.use("*", bodyLimit({ maxSize: 4 * 1024 }));

export const MAX_SESSIONS_PER_DAY = 10;
const UUID_RE = /^[0-9a-f-]{36}$/i;
const CLIENT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const INVALIDATE_REASONS = new Set(["hidden", "blur", "orientation", "navigation", "reload", "timing"]);

class Fail extends Error {
  constructor(status, error, extra = {}) {
    super(error);
    this.status = status;
    this.body = { error, ...extra };
  }
}

const unavailable = (c) => c.json({ error: "assessment_unavailable" }, 503);

function bankOrNull() {
  const loaded = getBank();
  return loaded.ok ? loaded.bank : null;
}

const owner = (c) => ({ visitorId: c.get("visitorId"), userId: c.get("user")?.id ?? null });
const ownedBy = (o) => sql`(visitor_id = ${o.visitorId} OR (${o.userId}::uuid IS NOT NULL AND user_id = ${o.userId}))`;

/** Runs `fn(tx, session)` with the caller's session row locked. */
async function withSession(c, id, fn) {
  if (!UUID_RE.test(id)) throw new Fail(404, "not_found");
  const bank = bankOrNull();
  if (!bank) throw new Fail(503, "assessment_unavailable");
  const o = owner(c);
  return sql.begin(async (tx) => {
    const [session] = await tx`
      SELECT * FROM assessment_sessions WHERE id = ${id} AND ${ownedBy(o)} FOR UPDATE`;
    if (!session) throw new Fail(404, "not_found");
    if (session.status !== "active") throw new Fail(409, "session_closed", { status: session.status, attemptId: session.attempt_id });
    if (session.content_hash !== bank.contentHash) {
      // The questions changed since this session started; it can't be scored.
      await tx`UPDATE assessment_sessions SET status = 'abandoned', end_reason = 'content_changed',
                 updated_at = ${clock.now()} WHERE id = ${id}`;
      throw new Fail(409, "content_changed");
    }
    if (o.userId && !session.user_id) {
      await tx`UPDATE assessment_sessions SET user_id = ${o.userId} WHERE id = ${id}`;
    }
    return fn(tx, session, bank);
  });
}

/** The response row for the session's current item (created when first reached). */
async function currentResponse(tx, session) {
  const itemId = session.item_order[session.position];
  await tx`
    INSERT INTO assessment_responses (session_id, item_id, position, presented_at)
    VALUES (${session.id}, ${itemId}, ${session.position}, ${clock.now()})
    ON CONFLICT DO NOTHING`;
  const [r] = await tx`SELECT * FROM assessment_responses WHERE session_id = ${session.id} AND item_id = ${itemId}`;
  return r;
}

/** Moves on after the current item; finishes the session after the last one. */
async function advance(tx, session, bank, c) {
  const now = clock.now();
  const next = session.position + 1;
  if (next < session.item_order.length) {
    const [updated] = await tx`
      UPDATE assessment_sessions SET position = ${next}, updated_at = ${now}
      WHERE id = ${session.id} RETURNING *`;
    return stepFor(tx, updated, bank, c);
  }
  const responses = await tx`SELECT item_id, status, choice_id, correct FROM assessment_responses WHERE session_id = ${session.id}`;
  const result = score(bank, session.item_order, responses);
  const answers = Object.fromEntries(responses.map((r) => [r.item_id, r.status === "invalid" ? null : r.choice_id]));
  const user = c.get("user");
  const seconds = Math.max(0, Math.round((now - new Date(session.started_at)) / 1000));
  const [attempt] = await tx`
    INSERT INTO quiz_attempts (visitor_id, user_id, answers, correct, total, duration_seconds, lang, iq, email,
      kind, assessment_version, content_hash, domain_scores, invalid_count, created_at)
    VALUES (${session.visitor_id}, ${session.user_id ?? user?.id ?? null}, ${tx.json(answers)},
      ${result.correct}, ${result.valid}, ${seconds}, ${session.lang}, ${null}, ${user?.email ?? null},
      'reasoning', ${session.version}, ${session.content_hash}, ${tx.json(result.domains)}, ${result.invalid}, ${now})
    RETURNING id`;
  await tx`
    UPDATE assessment_sessions SET status = 'completed', attempt_id = ${attempt.id}, completed_at = ${now},
      updated_at = ${now}, position = ${session.item_order.length}
    WHERE id = ${session.id}`;
  return { completed: true, attemptId: attempt.id, durationSeconds: seconds };
}

/** The public step for the session's current item, healing an interrupted exposure. */
async function stepFor(tx, session, bank, c) {
  const r = await currentResponse(tx, session);
  const item = bank.byId.get(r.item_id);
  if (isMemory(item) && r.status === "exposing") {
    // The page was reloaded or lost while the stimulus was showing: no replay.
    const problem = exposureProblem(item.visual, new Date(r.exposure_started_at), clock.now());
    if (problem) return invalidate(tx, session, bank, r, "reload", c);
  }
  return { step: publicStep(bank, session, r) };
}

async function invalidate(tx, session, bank, r, reason, c) {
  await tx`
    UPDATE assessment_responses SET status = 'invalid', invalid_reason = ${reason}
    WHERE session_id = ${session.id} AND item_id = ${r.item_id}`;
  const next = await advance(tx, session, bank, c);
  return { invalidated: r.item_id, ...next };
}

function sessionSummary(session, bank) {
  return {
    id: session.id,
    lang: session.lang,
    version: session.version,
    position: session.position,
    total: session.item_order.length,
    startedAt: session.started_at,
    current: bank && session.content_hash === bank.contentHash,
  };
}

const respond = (c, fn) =>
  fn().catch((err) => {
    if (err instanceof Fail) return c.json(err.body, err.status);
    throw err;
  });

/** Whether the assessment can be taken, in which languages, and any session in progress. */
assessment.get("/status", async (c) => {
  const loaded = getBank();
  if (!loaded.ok) return c.json({ available: false });
  const bank = loaded.bank;
  const o = owner(c);
  const [active] = await sql`
    SELECT * FROM assessment_sessions WHERE status = 'active' AND ${ownedBy(o)}
    ORDER BY updated_at DESC LIMIT 1`;
  const order = itemOrder(bank);
  return c.json({
    available: true,
    version: bank.version,
    locales: bank.locales,
    itemCount: order.length,
    domains: DOMAINS.map((d) => ({ id: d, items: order.filter((id) => bank.byId.get(id).domain === d).length })),
    active: active ? sessionSummary(active, bank) : null,
  });
});

/**
 * Starts a session in `lang` (idempotent per clientSessionId). While another
 * session is active it is returned instead, unless `restart` is true; the old
 * one is then abandoned.
 */
assessment.post("/sessions", (c) =>
  respond(c, async () => {
    const bank = bankOrNull();
    if (!bank) return unavailable(c);
    const body = await c.req.json().catch(() => ({}));
    const clientId = typeof body.clientSessionId === "string" ? body.clientSessionId : "";
    if (!CLIENT_ID_RE.test(clientId)) return c.json({ error: "invalid_request" }, 400);
    if (!bank.locales.includes(body.lang)) return c.json({ error: "lang_unavailable", locales: bank.locales }, 400);
    const o = owner(c);
    const now = clock.now();

    const result = await sql.begin(async (tx) => {
      // Serialize starts for this visitor so a double click makes one session.
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"assessment:" + o.visitorId}))`;
      const [same] = await tx`
        SELECT * FROM assessment_sessions WHERE visitor_id = ${o.visitorId} AND client_session_id = ${clientId}`;
      if (same) return { session: same, resumed: true };
      const [active] = await tx`
        SELECT * FROM assessment_sessions WHERE status = 'active' AND ${ownedBy(o)}
        ORDER BY updated_at DESC LIMIT 1`;
      if (active && body.restart !== true) return { session: active, resumed: true };
      if (active) {
        await tx`UPDATE assessment_sessions SET status = 'abandoned', end_reason = 'restarted', updated_at = ${now}
                 WHERE id = ${active.id}`;
      }
      const [{ recent }] = await tx`
        SELECT count(*)::int AS recent FROM assessment_sessions
        WHERE started_at > ${new Date(now.getTime() - 24 * 3600 * 1000)} AND ${ownedBy(o)}`;
      if (recent >= MAX_SESSIONS_PER_DAY) throw new Fail(429, "rate_limited");
      const order = itemOrder(bank);
      const [session] = await tx`
        INSERT INTO assessment_sessions (client_session_id, visitor_id, user_id, version, content_hash, lang,
          item_order, choice_orders, started_at, updated_at)
        VALUES (${clientId}, ${o.visitorId}, ${o.userId}, ${bank.version}, ${bank.contentHash}, ${body.lang},
          ${tx.json(order)}, ${tx.json(choiceOrders(order))}, ${now}, ${now})
        RETURNING *`;
      return { session, resumed: false };
    });
    if (!result.resumed) await recordEvent(c, "assessment_start", { props: { lang: body.lang, version: bank.version } });
    return c.json({ session: sessionSummary(result.session, bank), resumed: result.resumed }, result.resumed ? 200 : 201);
  }),
);

/** The current step of a session (after a refresh or a lost connection). */
assessment.get("/sessions/:id", (c) =>
  respond(c, async () => {
    const out = await withSession(c, c.req.param("id"), (tx, session, bank) =>
      stepFor(tx, session, bank, c).then((r) => ({ session: sessionSummary(session, bank), ...r })),
    );
    return c.json(out);
  }),
);

/** Ends a session without a result (the user chose to start over). */
assessment.post("/sessions/:id/abandon", (c) =>
  respond(c, async () => {
    await withSession(c, c.req.param("id"), (tx, session) =>
      tx`UPDATE assessment_sessions SET status = 'abandoned', end_reason = 'user', updated_at = ${clock.now()}
         WHERE id = ${session.id}`,
    );
    return c.json({ ok: true });
  }),
);

async function readItemBody(c) {
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.itemId !== "string" || body.itemId.length > 64) throw new Fail(400, "invalid_request");
  return body;
}

/** Checks that `itemId` is the session's current item; otherwise 409 with the real step. */
async function current(tx, session, bank, itemId, c) {
  const expected = session.item_order[session.position];
  if (itemId !== expected) {
    const step = await stepFor(tx, session, bank, c);
    throw new Fail(409, "not_current_item", step);
  }
  return currentResponse(tx, session);
}

/** Starts a memory exposure and releases its stimulus, once. */
assessment.post("/sessions/:id/exposure", (c) =>
  respond(c, async () => {
    const body = await readItemBody(c);
    const out = await withSession(c, c.req.param("id"), async (tx, session, bank) => {
      const r = await current(tx, session, bank, body.itemId, c);
      const item = bank.byId.get(r.item_id);
      if (!isMemory(item)) throw new Fail(400, "not_a_memory_item");
      if (r.status === "exposing") return invalidate(tx, session, bank, r, "replay", c);
      if (r.status !== "presented") throw new Fail(409, "exposure_done", { step: publicStep(bank, session, r) });
      await tx`
        UPDATE assessment_responses SET status = 'exposing', exposure_started_at = ${clock.now()}
        WHERE session_id = ${session.id} AND item_id = ${r.item_id}`;
      return { stimulus: item.visual.stimulus, durationMs: exposureMs(item.visual) };
    });
    return c.json(out);
  }),
);

/** Ends a memory exposure; the question and choices come back if it was valid. */
assessment.post("/sessions/:id/exposure/complete", (c) =>
  respond(c, async () => {
    const body = await readItemBody(c);
    const out = await withSession(c, c.req.param("id"), async (tx, session, bank) => {
      const r = await current(tx, session, bank, body.itemId, c);
      if (r.status !== "exposing") throw new Fail(409, "not_exposing", await stepFor(tx, session, bank, c));
      const item = bank.byId.get(r.item_id);
      const problem = exposureProblem(item.visual, new Date(r.exposure_started_at), clock.now());
      if (problem) return invalidate(tx, session, bank, r, "timing", c);
      const [updated] = await tx`
        UPDATE assessment_responses SET status = 'answerable', exposure_completed_at = ${clock.now()}
        WHERE session_id = ${session.id} AND item_id = ${r.item_id} RETURNING *`;
      return { step: publicStep(bank, session, updated) };
    });
    return c.json(out);
  }),
);

/** The page reports that a memory exposure was interrupted (hidden, rotated, left). */
assessment.post("/sessions/:id/invalidate", (c) =>
  respond(c, async () => {
    const body = await readItemBody(c);
    const reason = INVALIDATE_REASONS.has(body.reason) ? body.reason : "hidden";
    const out = await withSession(c, c.req.param("id"), async (tx, session, bank) => {
      const r = await current(tx, session, bank, body.itemId, c);
      // Only a running exposure can be voided; a question on screen stays answerable.
      if (r.status !== "exposing") throw new Fail(409, "not_exposing", await stepFor(tx, session, bank, c));
      return invalidate(tx, session, bank, r, reason, c);
    });
    return c.json(out);
  }),
);

/** Answers the current item. The first answer counts; repeating it is harmless. */
assessment.post("/sessions/:id/answers", (c) =>
  respond(c, async () => {
    const body = await readItemBody(c);
    if (!["A", "B", "C", "D"].includes(body.choiceId)) return c.json({ error: "invalid_choice" }, 400);
    const out = await withSession(c, c.req.param("id"), async (tx, session, bank) => {
      const expected = session.item_order[session.position];
      if (body.itemId !== expected) {
        // A repeat of an answer already saved (double click, retry after a lost response).
        const [earlier] = await tx`
          SELECT choice_id FROM assessment_responses
          WHERE session_id = ${session.id} AND item_id = ${body.itemId} AND status = 'answered'`;
        if (earlier && earlier.choice_id === body.choiceId) {
          return { duplicate: true, ...(await stepFor(tx, session, bank, c)) };
        }
        if (earlier) throw new Fail(409, "already_answered", await stepFor(tx, session, bank, c));
        throw new Fail(409, "not_current_item", await stepFor(tx, session, bank, c));
      }
      const r = await currentResponse(tx, session);
      const item = bank.byId.get(r.item_id);
      if (isMemory(item) && r.status !== "answerable") throw new Fail(409, "exposure_required", await stepFor(tx, session, bank, c));
      await tx`
        UPDATE assessment_responses
        SET status = 'answered', choice_id = ${body.choiceId}, correct = ${body.choiceId === item.answer},
            answered_at = ${clock.now()}
        WHERE session_id = ${session.id} AND item_id = ${r.item_id}`;
      return advance(tx, session, bank, c);
    });
    if (out.completed) {
      await recordEvent(c, "quiz_complete", { props: { attemptId: out.attemptId, duration: out.durationSeconds, kind: "reasoning" } });
    }
    return c.json(out);
  }),
);

/**
 * The report for a finished attempt: for its signed-in owner, once purchased (or while
 * a member). Aggregates only: no item, key or explanation is ever returned.
 */
assessment.get("/results/:attemptId", async (c) => {
  const id = c.req.param("attemptId");
  if (!UUID_RE.test(id)) return c.json({ error: "not_found" }, 404);
  // Like the purchased score in the account: only for the signed-in owner,
  // never for whoever else uses the same browser.
  const user = c.get("user");
  if (!user) return c.json({ error: "login_required" }, 401);
  const [row] = await sql`
    SELECT id, kind, assessment_version, correct, total, invalid_count, domain_scores, lang, created_at,
           unlocked_at, user_id
    FROM quiz_attempts WHERE id = ${id} AND kind = 'reasoning' AND user_id = ${user.id}`;
  if (!row) return c.json({ error: "not_found" }, 404);
  let allowed = !!row.unlocked_at;
  if (!allowed) {
    const [sub] = await sql`SELECT * FROM subscriptions WHERE user_id = ${user.id}`;
    allowed = hasPremiumAccess(sub, clock.now());
  }
  if (!allowed) return c.json({ error: "locked" }, 402);
  return c.json({
    attemptId: row.id,
    version: row.assessment_version,
    lang: row.lang,
    completedAt: row.created_at,
    purchased: !!row.unlocked_at,
    correct: row.correct,
    valid: row.total,
    invalid: row.invalid_count ?? 0,
    domains: DOMAINS.map((d) => ({ id: d, ...(row.domain_scores?.[d] ?? { correct: 0, valid: 0, total: 0, sufficient: false }) })),
  });
});
