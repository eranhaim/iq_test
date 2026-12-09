/**
 * Premium training: rounds, levels, daily workouts and personal progress.
 *
 * - Playing (starting, answering, submitting, voiding a round; workout
 *   changes) needs premium access, checked on the server for every request.
 * - Reading one's own history (games overview, progress) needs only a signed-in
 *   user, so performance data stays available to its owner after premium ends.
 * - Every query is scoped to the signed-in user; another user's round id is
 *   simply "not found".
 * - The server builds each item and scores every answer itself; the client
 *   only sends what the player did.
 */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { hasPremiumAccess } from "../billing/subscriptions.js";
import { clock } from "../clock.js";
import { sql } from "../db.js";
import { BadResponse, recommend } from "../games/common.js";
import { GAMES, GAME_IDS, MODES, buildRound, isGame, tutorialItem } from "../games/index.js";
import { newSeed } from "../games/rng.js";
import { WORKOUT_DAYS, localDate } from "../games/workouts.js";
import { requireUser } from "../middleware.js";

export const premium = new Hono();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const INPUT_METHODS = ["touch", "mouse", "keyboard", "pen"];
const MODE = "standard";

premium.use("*", requireUser, bodyLimit({ maxSize: 32 * 1024 }));

/** Premium access for this request, from the subscription as it is now. */
async function requirePremium(c, next) {
  const [sub] = await sql`SELECT * FROM subscriptions WHERE user_id = ${c.get("user").id}`;
  if (!hasPremiumAccess(sub, clock.now())) return c.json({ error: "premium_required" }, 402);
  await next();
}

const badRequest = (c, error = "bad_request") => c.json({ error }, 400);

async function readJson(c) {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

/** The user's level for a game (level 1 and an open streak if never set). */
async function getLevel(db, userId, game) {
  const [row] = await db`
    SELECT level, streak_started_at FROM game_levels
    WHERE user_id = ${userId} AND game = ${game} AND mode = ${MODE}`;
  return row ?? { level: 1, streak_started_at: new Date(0) };
}

/** Sets a level by choice; a manual choice starts a new streak. */
async function setLevel(db, userId, game, level) {
  const now = clock.now();
  await db`
    INSERT INTO game_levels (user_id, game, mode, level, streak_started_at, updated_at)
    VALUES (${userId}, ${game}, ${MODE}, ${level}, ${now}, ${now})
    ON CONFLICT (user_id, game, mode) DO UPDATE SET
      level = EXCLUDED.level, streak_started_at = EXCLUDED.streak_started_at, updated_at = EXCLUDED.updated_at`;
}

/**
 * The difficulty suggestion for a game at the user's current level: scored,
 * completed rounds at that level, mode and scoring version since the streak
 * started (and, for the reaction game, with the same input method).
 */
async function recommendationFor(db, userId, gameId, inputMethod = null) {
  const game = GAMES[gameId];
  const { level, streak_started_at: since } = await getLevel(db, userId, gameId);
  const rows = await db`
    SELECT raw, extra_ok FROM game_rounds
    WHERE user_id = ${userId} AND game = ${gameId} AND mode = ${MODE} AND level = ${level}
      AND kind = 'scored' AND status = 'completed' AND scoring_version = ${game.scoringVersion}
      AND completed_at >= ${since}
      ${game.byInputMethod && inputMethod ? db`AND input_method = ${inputMethod}` : db``}
    ORDER BY completed_at, created_at`;
  const r = recommend(level, rows.map((x) => ({ raw: x.raw, extraOk: x.extra_ok })));
  return { level, offer: r.offer, suggestedLevel: r.offer === "up" ? level + 1 : r.offer === "down" ? level - 1 : null };
}

function resultOf(row) {
  if (row.status !== "completed") return null;
  return {
    points: row.points,
    max: row.max_points,
    raw: row.raw,
    extraOk: row.extra_ok,
    details: row.details,
    recommendation: row.recommendation,
    inputMethod: row.input_method,
    completedAt: row.completed_at,
  };
}

/** What the client sees of a round: never the answer before it is given. */
function publicRound(row) {
  const game = GAMES[row.game];
  return {
    id: row.id,
    clientRoundId: row.client_round_id,
    game: row.game,
    level: row.level,
    mode: row.mode,
    kind: row.kind,
    status: row.status,
    voidReason: row.void_reason,
    item: game.publicItem(row.item),
    // Rule Machine: feedback for the items already answered.
    answers: row.game === "ruleMachine" ? (row.draft?.answers ?? row.item.items.map(() => null)) : undefined,
    workout: row.workout_id ? { id: row.workout_id, position: row.workout_position } : null,
    result: resultOf(row),
    createdAt: row.created_at,
  };
}

async function todaysWorkout(db, userId) {
  const today = localDate(clock.now());
  const [workout] = await db`SELECT * FROM workouts WHERE user_id = ${userId} AND local_date = ${today}`;
  return workout ?? null;
}

/** Marks a workout exercise done (once) and the workout complete after the third. */
async function completeWorkoutItem(tx, row) {
  if (!row.workout_id || row.kind !== "scored") return;
  const now = clock.now();
  await tx`
    UPDATE workout_items SET completed_round_id = ${row.id}, completed_at = ${now}
    WHERE workout_id = ${row.workout_id} AND position = ${row.workout_position} AND completed_round_id IS NULL`;
  await tx`
    UPDATE workouts SET completed_at = ${now}
    WHERE id = ${row.workout_id} AND completed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM workout_items WHERE workout_id = ${row.workout_id} AND completed_round_id IS NULL)`;
}

/** Stores a scored answer. Called with the round row locked. */
async function completeRound(tx, row, scored, { response, draft = row.draft, inputMethod }) {
  const now = clock.now();
  const [done] = await tx`
    UPDATE game_rounds SET
      status = 'completed', completed_at = ${now}, response = ${tx.json(response)},
      draft = ${draft ? tx.json(draft) : null}, input_method = ${inputMethod},
      points = ${scored.points}, max_points = ${scored.max}, raw = ${scored.raw},
      extra_ok = ${scored.extraOk}, details = ${tx.json(scored.details)}
    WHERE id = ${row.id} RETURNING *`;
  if (done.kind === "scored") {
    const recommendation = await recommendationFor(tx, done.user_id, done.game, inputMethod);
    // The suggestion refers to the level the round was played at.
    const value = recommendation.level === done.level ? recommendation : { level: done.level, offer: null, suggestedLevel: null };
    await tx`UPDATE game_rounds SET recommendation = ${tx.json(value)} WHERE id = ${done.id}`;
    done.recommendation = value;
    await completeWorkoutItem(tx, done);
  }
  return done;
}

const parseInputMethod = (value) => (INPUT_METHODS.includes(value) ? value : null);

/* ---------------------------------------------------------------- reading */

/** Each game: the user's level, the current suggestion and how much they've played. */
premium.get("/games", async (c) => {
  const userId = c.get("user").id;
  const stats = await sql`
    SELECT game,
      count(*) FILTER (WHERE kind = 'scored' AND status = 'completed')::int AS rounds,
      count(*) FILTER (WHERE kind = 'tutorial' AND status = 'completed')::int AS tutorials,
      max(completed_at) FILTER (WHERE kind = 'scored' AND status = 'completed') AS last_played_at
    FROM game_rounds WHERE user_id = ${userId} GROUP BY game`;
  const byGame = Object.fromEntries(stats.map((s) => [s.game, s]));
  const games = [];
  for (const id of GAME_IDS) {
    const rec = await recommendationFor(sql, userId, id);
    const s = byGame[id];
    games.push({
      id,
      category: GAMES[id].category,
      timed: GAMES[id].timed,
      level: rec.level,
      offer: rec.offer,
      suggestedLevel: rec.suggestedLevel,
      rounds: s?.rounds ?? 0,
      tutorials: s?.tutorials ?? 0,
      lastPlayedAt: s?.last_played_at ?? null,
    });
  }
  return c.json({ games, modes: MODES });
});

/** The user's own completed scored rounds of one game, oldest first. */
premium.get("/progress/:game", async (c) => {
  const gameId = c.req.param("game");
  if (!isGame(gameId)) return c.json({ error: "not_found" }, 404);
  const rows = await sql`
    SELECT * FROM (
      SELECT id, level, mode, scoring_version, input_method, points, max_points, raw, details, completed_at, created_at
      FROM game_rounds
      WHERE user_id = ${c.get("user").id} AND game = ${gameId} AND kind = 'scored' AND status = 'completed'
      ORDER BY completed_at DESC LIMIT 500
    ) r ORDER BY completed_at, created_at`;
  const { level } = await getLevel(sql, c.get("user").id, gameId);
  return c.json({
    game: gameId,
    level,
    rounds: rows.map((r) => ({
      id: r.id,
      level: r.level,
      mode: r.mode,
      scoringVersion: r.scoring_version,
      inputMethod: r.input_method,
      points: r.points,
      max: r.max_points,
      raw: r.raw,
      medianRt: r.details?.medianRt ?? null,
      falseMarks: r.details?.falseMarks ?? null,
      completedAt: r.completed_at,
    })),
  });
});

/** One of the user's rounds (refreshing after an answer returns the stored feedback). */
premium.get("/rounds/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "not_found" }, 404);
  const [row] = await sql`SELECT * FROM game_rounds WHERE id = ${id} AND user_id = ${c.get("user").id}`;
  if (!row) return c.json({ error: "not_found" }, 404);
  return c.json({ round: publicRound(row) });
});

/* ---------------------------------------------------------------- playing */

/** Choose a level (also how a suggestion is accepted). Starts a new streak. */
premium.post("/games/:game/level", requirePremium, async (c) => {
  const gameId = c.req.param("game");
  if (!isGame(gameId)) return c.json({ error: "not_found" }, 404);
  const body = await readJson(c);
  const level = body?.level;
  if (!Number.isInteger(level) || level < 1 || level > 5) return badRequest(c, "bad_level");
  await setLevel(sql, c.get("user").id, gameId, level);
  return c.json({ game: gameId, ...(await recommendationFor(sql, c.get("user").id, gameId)) });
});

/**
 * Start a round. Idempotent per clientRoundId: repeating the request returns
 * the same round. kind: "scored" (default), "tutorial" (guided example) or
 * "practice" (replay of a finished round; never counted).
 */
premium.post("/rounds", requirePremium, async (c) => {
  const userId = c.get("user").id;
  const body = await readJson(c);
  if (!body) return badRequest(c);
  const { clientRoundId, game: gameId, kind = "scored" } = body;
  if (typeof clientRoundId !== "string" || !CLIENT_ID_RE.test(clientRoundId)) return badRequest(c, "bad_client_round_id");

  const [existing] = await sql`
    SELECT * FROM game_rounds WHERE user_id = ${userId} AND client_round_id = ${clientRoundId}`;
  if (existing) return c.json({ round: publicRound(existing) });

  if (!isGame(gameId)) return badRequest(c, "unknown_game");
  if (!["scored", "tutorial", "practice"].includes(kind)) return badRequest(c, "bad_kind");
  const game = GAMES[gameId];

  let level;
  let item;
  let source;
  let practiceOf = null;
  let workout = null;
  let workoutPosition = null;
  const seed = newSeed();

  if (kind === "tutorial") {
    level = 1;
    item = tutorialItem(gameId);
    source = "reference";
  } else if (kind === "practice") {
    if (typeof body.practiceOf !== "string" || !UUID_RE.test(body.practiceOf)) return badRequest(c, "bad_practice_of");
    const [original] = await sql`
      SELECT * FROM game_rounds
      WHERE id = ${body.practiceOf} AND user_id = ${userId} AND game = ${gameId} AND status = 'completed'`;
    if (!original) return c.json({ error: "not_found" }, 404);
    level = original.level;
    item = original.item;
    source = "replay";
    practiceOf = original.id;
  } else {
    if (body.workoutPosition !== undefined) {
      workout = await todaysWorkout(sql, userId);
      const position = body.workoutPosition;
      if (!workout || !Number.isInteger(position)) return c.json({ error: "no_workout" }, 409);
      const [slot] = await sql`
        SELECT * FROM workout_items WHERE workout_id = ${workout.id} AND position = ${position}`;
      if (!slot || slot.game !== gameId) return c.json({ error: "not_in_workout" }, 409);
      if (slot.completed_round_id) return c.json({ error: "already_done" }, 409);
      workoutPosition = position;
    }
    const current = await getLevel(sql, userId, gameId);
    level = current.level;
    if (body.level !== undefined && workoutPosition === null) {
      if (!Number.isInteger(body.level) || body.level < 1 || body.level > 5) return badRequest(c, "bad_level");
      if (body.level !== current.level) await setLevel(sql, userId, gameId, body.level);
      level = body.level;
    }
    const ctx = {};
    if (gameId === "lightTrail") {
      const recent = await sql`
        SELECT item FROM game_rounds
        WHERE user_id = ${userId} AND game = ${gameId} AND level = ${level} AND kind = 'scored'
        ORDER BY created_at DESC LIMIT 5`;
      ctx.recent = recent.map((r) => r.item.sequence);
    }
    ({ item, source } = buildRound(gameId, level, seed, ctx));
  }

  const now = clock.now();
  const [row] = await sql`
    INSERT INTO game_rounds (user_id, client_round_id, game, level, mode, kind, scoring_version, content_version,
      seed, source, item, practice_of, workout_id, workout_position, created_at)
    VALUES (${userId}, ${clientRoundId}, ${gameId}, ${level}, ${MODE}, ${kind}, ${game.scoringVersion},
      ${game.contentVersion}, ${seed}, ${source}, ${sql.json(item)}, ${practiceOf}, ${workout?.id ?? null},
      ${workoutPosition}, ${now})
    ON CONFLICT (user_id, client_round_id) DO NOTHING
    RETURNING *`;
  if (!row) {
    const [raced] = await sql`
      SELECT * FROM game_rounds WHERE user_id = ${userId} AND client_round_id = ${clientRoundId}`;
    return c.json({ round: publicRound(raced) });
  }
  if (workout && !workout.started_at) {
    await sql`UPDATE workouts SET started_at = ${now} WHERE id = ${workout.id} AND started_at IS NULL`;
  }
  return c.json({ round: publicRound(row) }, 201);
});

/** Runs `fn` with the user's round locked; 404 for anyone else's or an unknown id. */
async function withRound(c, fn) {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "not_found" }, 404);
  const userId = c.get("user").id;
  const out = await sql.begin(async (tx) => {
    const [row] = await tx`SELECT * FROM game_rounds WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`;
    if (!row) return { status: 404, body: { error: "not_found" } };
    try {
      return await fn(tx, row);
    } catch (err) {
      if (err instanceof BadResponse) return { status: 400, body: { error: "bad_response", message: err.message } };
      throw err;
    }
  });
  return c.json(out.body, out.status ?? 200);
}

/**
 * Submit the answer to a round. Scored on the server. A repeated submission
 * (double click, retry after a lost response, refresh) returns the stored
 * result and changes nothing.
 */
premium.post("/rounds/:id/submit", requirePremium, async (c) => {
  const body = await readJson(c);
  if (!body) return badRequest(c);
  return withRound(c, async (tx, row) => {
    if (row.status === "completed") return { body: { round: publicRound(row), duplicate: true } };
    if (row.status === "void") return { status: 409, body: { error: "round_void" } };
    if (row.game === "ruleMachine") return { status: 400, body: { error: "answer_each_item" } };
    const game = GAMES[row.game];
    const response = body.response ?? {};
    const scored = game.score(row.item, response);
    const done = await completeRound(tx, row, scored, { response, inputMethod: parseInputMethod(body.inputMethod) });
    return { body: { round: publicRound(done), duplicate: false } };
  });
});

/**
 * Rule Machine: answer one item. Only the first answer to an item counts; a
 * repeat returns that first feedback. The fourth answer completes the round.
 */
premium.post("/rounds/:id/answer", requirePremium, async (c) => {
  const body = await readJson(c);
  if (!body) return badRequest(c);
  return withRound(c, async (tx, row) => {
    if (row.game !== "ruleMachine") return { status: 400, body: { error: "not_supported" } };
    if (row.status === "void") return { status: 409, body: { error: "round_void" } };
    const items = row.item.items;
    const index = body.index;
    if (!Number.isInteger(index) || index < 0 || index >= items.length) return { status: 400, body: { error: "bad_index" } };
    const answers = row.draft?.answers ?? items.map(() => null);
    if (answers[index] || row.status === "completed") {
      return { body: { feedback: answers[index], round: publicRound(row), duplicate: true } };
    }
    const feedback = GAMES.ruleMachine.answerItem(items[index], body.choice);
    answers[index] = feedback;
    const draft = { answers };
    let updated;
    if (answers.every(Boolean)) {
      const response = { answers: answers.map((a) => a.choice) };
      const scored = GAMES.ruleMachine.score(row.item, response);
      updated = await completeRound(tx, row, scored, { response, draft, inputMethod: parseInputMethod(body.inputMethod) });
    } else {
      [updated] = await tx`UPDATE game_rounds SET draft = ${tx.json(draft)} WHERE id = ${row.id} RETURNING *`;
    }
    return { body: { feedback, round: publicRound(updated), duplicate: false } };
  });
});

/**
 * Stop a round without a score: "interrupted" (the app went to the background
 * during exposure or measurement, the screen rotated, the language changed in
 * a timed game) or "cancelled" (the player left). Neither counts as a failure.
 */
premium.post("/rounds/:id/void", requirePremium, async (c) => {
  const body = await readJson(c);
  const reason = body?.reason === "cancelled" ? "cancelled" : "interrupted";
  return withRound(c, async (tx, row) => {
    if (row.status !== "active") return { body: { round: publicRound(row) } };
    const [updated] = await tx`
      UPDATE game_rounds SET status = 'void', void_reason = ${reason}
      WHERE id = ${row.id} RETURNING *`;
    return { body: { round: publicRound(updated) } };
  });
});

/* ---------------------------------------------------------------- workouts */

async function workoutView(db, userId, workout) {
  const items = await db`
    SELECT wi.position, wi.game, wi.planned_game, wi.completed_at, r.id AS round_id, r.points, r.max_points, r.raw, r.level
    FROM workout_items wi LEFT JOIN game_rounds r ON r.id = wi.completed_round_id
    WHERE wi.workout_id = ${workout.id} ORDER BY wi.position`;
  const plan = WORKOUT_DAYS[workout.day_number - 1];
  const out = [];
  for (const it of items) {
    const { level } = await getLevel(db, userId, it.game);
    out.push({
      position: it.position,
      game: it.game,
      plannedGame: it.planned_game,
      alternatives: plan.alternatives[it.position] ?? [],
      level,
      completed: !!it.completed_at,
      result: it.round_id ? { roundId: it.round_id, points: it.points, max: it.max_points, raw: it.raw, level: it.level } : null,
    });
  }
  return {
    id: workout.id,
    date: workout.local_date instanceof Date ? workout.local_date.toISOString().slice(0, 10) : workout.local_date,
    dayNumber: workout.day_number,
    startedAt: workout.started_at,
    completedAt: workout.completed_at,
    finishedEarlyAt: workout.finished_early_at,
    items: out,
  };
}

/** Today's workout, created on first look (day n of the user's own 7-day cycle). */
premium.get("/workout/today", requirePremium, async (c) => {
  const userId = c.get("user").id;
  const today = localDate(clock.now());
  const workout = await sql.begin(async (tx) => {
    const [found] = await tx`SELECT * FROM workouts WHERE user_id = ${userId} AND local_date = ${today}`;
    if (found) return found;
    const [{ n }] = await tx`SELECT count(*)::int AS n FROM workouts WHERE user_id = ${userId} AND local_date < ${today}`;
    const dayNumber = (n % 7) + 1;
    const [created] = await tx`
      INSERT INTO workouts (user_id, local_date, day_number, created_at)
      VALUES (${userId}, ${today}, ${dayNumber}, ${clock.now()})
      ON CONFLICT (user_id, local_date) DO NOTHING RETURNING *`;
    if (!created) return (await tx`SELECT * FROM workouts WHERE user_id = ${userId} AND local_date = ${today}`)[0];
    const plan = WORKOUT_DAYS[dayNumber - 1];
    for (const [i, game] of plan.games.entries()) {
      await tx`
        INSERT INTO workout_items (workout_id, position, game, planned_game)
        VALUES (${created.id}, ${i + 1}, ${game}, ${game})`;
    }
    return created;
  });
  return c.json({ workout: await workoutView(sql, userId, workout) });
});

/** Swap one game before the workout starts (any game not already in it). */
premium.post("/workout/today/swap", requirePremium, async (c) => {
  const userId = c.get("user").id;
  const body = await readJson(c);
  const { position, game } = body ?? {};
  if (!Number.isInteger(position) || !isGame(game)) return badRequest(c);
  const workout = await todaysWorkout(sql, userId);
  if (!workout) return c.json({ error: "no_workout" }, 409);
  if (workout.started_at) return c.json({ error: "already_started" }, 409);
  const items = await sql`SELECT position, game FROM workout_items WHERE workout_id = ${workout.id}`;
  if (!items.some((i) => i.position === position)) return badRequest(c);
  if (items.some((i) => i.game === game && i.position !== position)) return c.json({ error: "already_in_workout" }, 409);
  await sql`UPDATE workout_items SET game = ${game} WHERE workout_id = ${workout.id} AND position = ${position}`;
  return c.json({ workout: await workoutView(sql, userId, workout) });
});

/** "Finish for today": stop with the exercises done so far kept. */
premium.post("/workout/today/finish", requirePremium, async (c) => {
  const userId = c.get("user").id;
  const workout = await todaysWorkout(sql, userId);
  if (!workout) return c.json({ error: "no_workout" }, 409);
  const [updated] = await sql`
    UPDATE workouts SET finished_early_at = COALESCE(finished_early_at, ${clock.now()})
    WHERE id = ${workout.id} AND completed_at IS NULL RETURNING *`;
  return c.json({ workout: await workoutView(sql, userId, updated ?? workout) });
});
