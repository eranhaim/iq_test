/**
 * Premium training API: entitlement on the server, round lifecycle, scoring
 * on the server, duplicate submissions, interruption, cross-account access,
 * difficulty suggestions and daily workouts.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { Browser, makeMember, setup, signIn, teardown } from "./helpers.js";

const DAY = 24 * 60 * 60 * 1000;
let sql;
let app;
let clock;
let GAMES;
let GAME_IDS;
let solve;

before(async () => {
  ({ sql, app } = await setup());
  ({ clock } = await import("../src/clock.js"));
  ({ GAMES, GAME_IDS } = await import("../src/games/index.js"));
  const { changedCells } = await import("../src/games/shiftedWindow.js");
  const { solutions } = await import("../src/games/launchOrder.js");
  const { allSolutions } = await import("../src/games/sumTrail.js");
  const { targetCells } = await import("../src/games/dockScan.js");
  /** A perfect response for a stored item (the test reads the item from the database). */
  solve = {
    lightTrail: (it) => ({ selections: it.sequence }),
    shiftedWindow: (it) => ({ marks: changedCells(it) }),
    launchOrder: (it) => ({ order: solutions(it.cards, it.clues)[0] }),
    sumTrail: (it) => ({ path: allSolutions(it)[0] }),
    dockScan: (it) => ({ marks: targetCells(it) }),
    signalHold: (it) => ({ trials: it.trials.map((t) => ({ presses: t.type === "G" ? [300] : [] })) }),
  };
});
after(teardown);
beforeEach(() => clock.reset());

let seq = 0;
const email = (name) => `${name}-${(seq += 1)}-${crypto.randomBytes(3).toString("hex")}@example.test`;
const rid = () => crypto.randomBytes(12).toString("base64url");

async function member(name = "member", opts) {
  const b = new Browser(app);
  const user = await signIn(sql, b, email(name));
  await makeMember(sql, user.id, opts);
  return { b, user };
}

async function storedItem(roundId) {
  const [row] = await sql`SELECT item FROM game_rounds WHERE id = ${roundId}`;
  return row.item;
}

async function start(b, game, extra = {}) {
  const res = await b.post("/api/premium/rounds", { clientRoundId: rid(), game, ...extra });
  assert.ok([200, 201].includes(res.status), `${game}: ${res.status} ${res.text}`);
  return res.json.round;
}

/** Plays a whole round perfectly (or with `response`), through the API. */
async function play(b, game, { response, ...extra } = {}) {
  const round = await start(b, game, extra);
  const item = await storedItem(round.id);
  if (game === "ruleMachine") {
    let last;
    for (const [index, it] of item.items.entries()) {
      last = await b.post(`/api/premium/rounds/${round.id}/answer`, { index, choice: response?.[index] ?? it.answer });
      assert.equal(last.status, 200, last.text);
    }
    return last.json.round;
  }
  const res = await b.post(`/api/premium/rounds/${round.id}/submit`, { response: response ?? solve[game](item), inputMethod: "mouse" });
  assert.equal(res.status, 200, res.text);
  return res.json.round;
}

describe("entitlement", () => {
  test("not signed in: 401 everywhere", async () => {
    const b = new Browser(app);
    assert.equal((await b.get("/api/premium/games")).status, 401);
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "lightTrail" })).status, 401);
  });

  test("signed in without premium: playing is refused, own history is readable", async () => {
    const b = new Browser(app);
    await signIn(sql, b, email("free"));
    const res = await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "lightTrail" });
    assert.equal(res.status, 402);
    assert.equal(res.json.error, "premium_required");
    assert.equal((await b.get("/api/premium/workout/today")).status, 402);
    assert.equal((await b.get("/api/premium/games")).status, 200);
    assert.equal((await b.get("/api/premium/progress/lightTrail")).status, 200);
  });

  test("past_due has no access; canceled keeps access until the period ends", async () => {
    const { b, user } = await member("pd", { status: "past_due" });
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "dockScan" })).status, 402);
    await makeMember(sql, user.id, { status: "canceled", days: 3 });
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "dockScan" })).status, 201);
    clock.advance(4 * DAY);
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "dockScan" })).status, 402);
  });

  test("access ends when the subscription expires, also for a round already started", async () => {
    const { b } = await member("exp", { status: "active", days: 1 });
    const round = await start(b, "dockScan");
    clock.advance(2 * DAY);
    const res = await b.post(`/api/premium/rounds/${round.id}/submit`, { response: { marks: [] } });
    assert.equal(res.status, 402);
    // The data stays the user's: history is still readable.
    assert.equal((await b.get("/api/premium/progress/dockScan")).status, 200);
  });

  test("a purchased IQ result stays visible without premium", async () => {
    const b = new Browser(app);
    const user = await signIn(sql, b, email("iq"));
    await sql`
      INSERT INTO quiz_attempts (visitor_id, user_id, answers, correct, total, iq, unlocked_at)
      VALUES ('v-test', ${user.id}, '[]', 20, 30, 112, now())`;
    const me = await b.get("/api/me");
    assert.equal(me.json.isMember, false);
    assert.equal(me.json.latestResult.iq, 112);
    assert.equal(me.json.latestResult.purchased, true);
  });
});

describe("rounds", () => {
  test("every game: a perfect round scores 100% on the server", async () => {
    const { b } = await member("all");
    for (const game of GAME_IDS) {
      const round = await play(b, game);
      assert.equal(round.status, "completed", game);
      assert.equal(round.result.raw, 1, game);
      assert.equal(round.kind, "scored");
    }
  });

  test("all 70 reference challenges score as specified through the API", async () => {
    const { b } = await member("ref");
    const { referenceResponse } = await import("./reference-responses.js");
    for (const game of GAME_IDS) {
      for (const ref of GAMES[game].reference) {
        const round = await start(b, game, { level: ref.level });
        const item = game === "ruleMachine" ? { level: ref.level, items: [ref.item] } : ref.item;
        await sql`UPDATE game_rounds SET item = ${sql.json(item)} WHERE id = ${round.id}`;
        const { response, expect } = referenceResponse(game, ref);
        let result;
        if (game === "ruleMachine") {
          const res = await b.post(`/api/premium/rounds/${round.id}/answer`, { index: 0, choice: response });
          assert.equal(res.status, 200, res.text);
          result = res.json.round.result;
          assert.deepEqual(res.json.feedback.counterexample, expect.counterexample, ref.id);
        } else {
          const res = await b.post(`/api/premium/rounds/${round.id}/submit`, { response });
          assert.equal(res.status, 200, `${ref.id}: ${res.text}`);
          result = res.json.round.result;
        }
        assert.equal(result.points, expect.points, `${ref.id} points`);
        assert.equal(result.max, expect.max, `${ref.id} max`);
      }
    }
  });

  test("the client never sees the answer before answering", async () => {
    const { b } = await member("hidden");
    const round = await start(b, "ruleMachine");
    for (const it of round.item.items) assert.equal(it.answer, undefined);
    const text = JSON.stringify((await b.get(`/api/premium/rounds/${round.id}`)).json);
    assert.ok(!text.includes('"answer"'));
  });

  test("starting is idempotent per clientRoundId", async () => {
    const { b } = await member("idem");
    const clientRoundId = rid();
    const one = await b.post("/api/premium/rounds", { clientRoundId, game: "sumTrail" });
    const two = await b.post("/api/premium/rounds", { clientRoundId, game: "sumTrail" });
    assert.equal(one.status, 201);
    assert.equal(two.status, 200);
    assert.equal(one.json.round.id, two.json.round.id);
  });

  test("a double submission counts once and returns the stored result", async () => {
    const { b, user } = await member("dup");
    const round = await start(b, "dockScan");
    const item = await storedItem(round.id);
    const body = { response: solve.dockScan(item) };
    const [one, two] = await Promise.all([
      b.post(`/api/premium/rounds/${round.id}/submit`, body),
      b.post(`/api/premium/rounds/${round.id}/submit`, body),
    ]);
    assert.deepEqual([one.status, two.status], [200, 200]);
    assert.deepEqual([one.json.duplicate, two.json.duplicate].sort(), [false, true]);
    // A later, different answer changes nothing.
    const three = await b.post(`/api/premium/rounds/${round.id}/submit`, { response: { marks: [] } });
    assert.equal(three.json.duplicate, true);
    assert.equal(three.json.round.result.raw, 1);
    const rows = await sql`SELECT count(*)::int AS n FROM game_rounds WHERE user_id = ${user.id} AND status = 'completed'`;
    assert.equal(rows[0].n, 1);
    // Refresh after submitting returns the stored feedback.
    const again = await b.get(`/api/premium/rounds/${round.id}`);
    assert.equal(again.json.round.result.raw, 1);
  });

  test("Rule Machine: the first answer to an item counts", async () => {
    const { b } = await member("rm");
    const round = await start(b, "ruleMachine");
    const item = await storedItem(round.id);
    const wrong = item.items[0].options.find((o) => o.id !== item.items[0].answer).id;
    const first = await b.post(`/api/premium/rounds/${round.id}/answer`, { index: 0, choice: wrong });
    assert.equal(first.json.feedback.correct, false);
    assert.ok(first.json.feedback.counterexample);
    const retry = await b.post(`/api/premium/rounds/${round.id}/answer`, { index: 0, choice: item.items[0].answer });
    assert.equal(retry.json.duplicate, true);
    assert.equal(retry.json.feedback.correct, false);
    for (const index of [1, 2, 3]) {
      await b.post(`/api/premium/rounds/${round.id}/answer`, { index, choice: item.items[index].answer });
    }
    const done = (await b.get(`/api/premium/rounds/${round.id}`)).json.round;
    assert.equal(done.status, "completed");
    assert.equal(done.result.points, 3);
    assert.equal((await b.post(`/api/premium/rounds/${round.id}/submit`, { response: {} })).json.duplicate, true);
  });

  test("bad responses are refused without completing the round", async () => {
    const { b } = await member("bad");
    const round = await start(b, "lightTrail");
    const res = await b.post(`/api/premium/rounds/${round.id}/submit`, { response: { selections: [1] } });
    assert.equal(res.status, 400);
    assert.equal(res.json.error, "bad_response");
    assert.equal((await b.get(`/api/premium/rounds/${round.id}`)).json.round.status, "active");
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "chess" })).status, 400);
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: "x", game: "dockScan" })).status, 400);
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "dockScan", level: 9 })).status, 400);
  });

  test("an interrupted round can't be submitted and isn't a failure", async () => {
    const { b } = await member("void");
    const round = await start(b, "signalHold");
    const v = await b.post(`/api/premium/rounds/${round.id}/void`, { reason: "interrupted" });
    assert.equal(v.json.round.status, "void");
    assert.equal(v.json.round.voidReason, "interrupted");
    const item = await storedItem(round.id);
    const res = await b.post(`/api/premium/rounds/${round.id}/submit`, { response: solve.signalHold(item) });
    assert.equal(res.status, 409);
    const progress = await b.get("/api/premium/progress/signalHold");
    assert.equal(progress.json.rounds.length, 0);
  });

  test("tutorial and practice rounds never count", async () => {
    const { b } = await member("tut");
    const tut = await play(b, "launchOrder", { kind: "tutorial" });
    assert.equal(tut.kind, "tutorial");
    assert.equal(tut.level, 1);
    const scored = await play(b, "launchOrder");
    const practice = await play(b, "launchOrder", { kind: "practice", practiceOf: scored.id });
    assert.equal(practice.kind, "practice");
    assert.deepEqual(practice.item, scored.item, "practice replays the same item");
    const progress = await b.get("/api/premium/progress/launchOrder");
    assert.equal(progress.json.rounds.length, 1);
    const games = (await b.get("/api/premium/games")).json.games;
    const lo = games.find((g) => g.id === "launchOrder");
    assert.equal(lo.rounds, 1);
    assert.equal(lo.tutorials, 1);
    assert.equal(lo.offer, null, "one scored round is not a streak");
  });
});

describe("cross-account access", () => {
  test("another user's round is not found, and their data never leaks", async () => {
    const alice = await member("alice");
    const bob = await member("bob");
    const round = await play(alice.b, "sumTrail");
    const active = await start(alice.b, "dockScan");
    assert.equal((await bob.b.get(`/api/premium/rounds/${round.id}`)).status, 404);
    assert.equal((await bob.b.post(`/api/premium/rounds/${active.id}/submit`, { response: { marks: [] } })).status, 404);
    assert.equal((await bob.b.post(`/api/premium/rounds/${active.id}/void`, {})).status, 404);
    assert.equal((await bob.b.post(`/api/premium/rounds/${active.id}/answer`, { index: 0, choice: "a" })).status, 404);
    assert.equal((await bob.b.post("/api/premium/rounds", { clientRoundId: rid(), game: "sumTrail", kind: "practice", practiceOf: round.id })).status, 404);
    assert.equal((await bob.b.get("/api/premium/progress/sumTrail")).json.rounds.length, 0);
    assert.equal((await alice.b.get(`/api/premium/rounds/${active.id}`)).json.round.status, "active");
    // The same clientRoundId in two accounts makes two separate rounds.
    const shared = rid();
    const a = await alice.b.post("/api/premium/rounds", { clientRoundId: shared, game: "dockScan" });
    const c = await bob.b.post("/api/premium/rounds", { clientRoundId: shared, game: "dockScan" });
    assert.notEqual(a.json.round.id, c.json.round.id);
    assert.equal((await bob.b.get("/api/premium/rounds/not-a-uuid")).status, 404);
  });
});

describe("difficulty", () => {
  test("two perfect rounds suggest the next level; accepting starts a new streak", async () => {
    const { b } = await member("up");
    const first = await play(b, "sumTrail");
    assert.equal(first.result.recommendation.offer, null);
    const second = await play(b, "sumTrail");
    assert.equal(second.result.recommendation.offer, "up");
    assert.equal(second.result.recommendation.suggestedLevel, 2);
    const accepted = await b.post("/api/premium/games/sumTrail/level", { level: 2 });
    assert.equal(accepted.json.level, 2);
    assert.equal(accepted.json.offer, null);
    const next = await start(b, "sumTrail");
    assert.equal(next.level, 2);
  });

  test("two rounds under 60% suggest an easier level", async () => {
    const { b } = await member("down");
    await b.post("/api/premium/games/dockScan/level", { level: 3 });
    await play(b, "dockScan", { response: { marks: [] } });
    const second = await play(b, "dockScan", { response: { marks: [] } });
    assert.equal(second.result.recommendation.offer, "down");
    assert.equal(second.result.recommendation.suggestedLevel, 2);
  });

  test("false marks block the up suggestion (Dock Scan)", async () => {
    const { b } = await member("ds");
    await b.post("/api/premium/games/dockScan/level", { level: 4 });
    const { targetCells } = await import("../src/games/dockScan.js");
    const round = async (withFalseMark) => {
      const r = await start(b, "dockScan");
      const item = await storedItem(r.id);
      const targets = targetCells(item);
      const wrong = item.board.map((_, j) => j + 1).find((cell) => !targets.includes(cell));
      const marks = withFalseMark ? [...targets, wrong] : targets;
      return (await b.post(`/api/premium/rounds/${r.id}/submit`, { response: { marks } })).json.round.result;
    };
    const a = await round(true);
    assert.ok(a.raw >= 0.8 && a.extraOk === false, "over 80% but with a false mark");
    assert.equal((await round(true)).recommendation.offer, null);
    assert.equal((await round(false)).recommendation.offer, null);
    assert.equal((await round(false)).recommendation.offer, "up");
  });

  test("a manual level choice starts a new streak", async () => {
    const { b } = await member("manual");
    await play(b, "lightTrail");
    await b.post("/api/premium/games/lightTrail/level", { level: 1 });
    const after = await play(b, "lightTrail");
    assert.equal(after.result.recommendation.offer, null, "the round before the choice doesn't count");
    const again = await play(b, "lightTrail");
    assert.equal(again.result.recommendation.offer, "up");
  });

  test("Signal or Hold streaks are kept per input method", async () => {
    const { b } = await member("input");
    const playWith = async (inputMethod) => {
      const round = await start(b, "signalHold");
      const item = await storedItem(round.id);
      const res = await b.post(`/api/premium/rounds/${round.id}/submit`, { response: solve.signalHold(item), inputMethod });
      return res.json.round;
    };
    await playWith("touch");
    const second = await playWith("keyboard");
    assert.equal(second.result.recommendation.offer, null);
    const third = await playWith("keyboard");
    assert.equal(third.result.recommendation.offer, "up");
    assert.equal(third.result.inputMethod, "keyboard");
  });

  test("the Light Trail generator avoids the user's recent sequences", async () => {
    const { b } = await member("recent");
    const seen = [];
    for (let i = 0; i < 12; i += 1) {
      const round = await start(b, "lightTrail");
      const { sequence } = await storedItem(round.id);
      const recent = seen.slice(-5);
      const reversed = [...sequence].reverse().join();
      assert.ok(!recent.some((s) => s === sequence.join() || s === reversed), `round ${i}`);
      seen.push(sequence.join());
      await b.post(`/api/premium/rounds/${round.id}/void`, { reason: "cancelled" });
    }
  });
});

describe("daily workout", () => {
  test("day 1 plan, swap before starting, three exercises, then done", async () => {
    const { b } = await member("workout");
    const { workout } = (await b.get("/api/premium/workout/today")).json;
    assert.equal(workout.dayNumber, 1);
    assert.deepEqual(workout.items.map((i) => i.game), ["lightTrail", "launchOrder", "dockScan"]);
    // Swap the third game before starting.
    const swapped = await b.post("/api/premium/workout/today/swap", { position: 3, game: "sumTrail" });
    assert.equal(swapped.json.workout.items[2].game, "sumTrail");
    assert.equal(swapped.json.workout.items[2].plannedGame, "dockScan");
    assert.equal((await b.post("/api/premium/workout/today/swap", { position: 3, game: "lightTrail" })).status, 409);

    // Exercise 1, interrupted: the workout keeps going with a new item.
    const interrupted = await start(b, "lightTrail", { workoutPosition: 1 });
    await b.post(`/api/premium/rounds/${interrupted.id}/void`, { reason: "interrupted" });
    assert.equal((await b.post("/api/premium/workout/today/swap", { position: 3, game: "dockScan" })).status, 409, "no swap after starting");
    await play(b, "lightTrail", { workoutPosition: 1 });
    let view = (await b.get("/api/premium/workout/today")).json.workout;
    assert.deepEqual(view.items.map((i) => i.completed), [true, false, false]);
    assert.ok(view.startedAt);
    assert.equal(view.completedAt, null);

    // A second round for a finished exercise is refused.
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "lightTrail", workoutPosition: 1 })).status, 409);
    // The wrong game for a position is refused.
    assert.equal((await b.post("/api/premium/rounds", { clientRoundId: rid(), game: "dockScan", workoutPosition: 2 })).status, 409);

    await play(b, "launchOrder", { workoutPosition: 2 });
    // Tutorials inside the workout don't complete it.
    await play(b, "sumTrail", { kind: "tutorial" });
    view = (await b.get("/api/premium/workout/today")).json.workout;
    assert.equal(view.completedAt, null);
    await play(b, "sumTrail", { workoutPosition: 3 });
    view = (await b.get("/api/premium/workout/today")).json.workout;
    assert.ok(view.completedAt);
    assert.ok(view.items.every((i) => i.result && i.result.raw === 1));
  });

  test("finish for today keeps what was done; the next day is day 2", async () => {
    const { b } = await member("early");
    await b.get("/api/premium/workout/today");
    await play(b, "lightTrail", { workoutPosition: 1 });
    const finished = (await b.post("/api/premium/workout/today/finish")).json.workout;
    assert.ok(finished.finishedEarlyAt);
    assert.equal(finished.items[0].completed, true);
    clock.advance(DAY);
    const next = (await b.get("/api/premium/workout/today")).json.workout;
    assert.equal(next.dayNumber, 2);
    assert.deepEqual(next.items.map((i) => i.game), ["shiftedWindow", "sumTrail", "ruleMachine"]);
    assert.ok(next.items.every((i) => !i.completed));
  });

  test("days cycle 1..7 and back to 1", async () => {
    const { b } = await member("cycle");
    const days = [];
    for (let i = 0; i < 8; i += 1) {
      days.push((await b.get("/api/premium/workout/today")).json.workout.dayNumber);
      clock.advance(DAY);
    }
    assert.deepEqual(days, [1, 2, 3, 4, 5, 6, 7, 1]);
  });

  test("a workout round finished after midnight still completes its own workout", async () => {
    const { b } = await member("midnight");
    await b.get("/api/premium/workout/today");
    const round = await start(b, "lightTrail", { workoutPosition: 1 });
    clock.advance(DAY);
    const item = await storedItem(round.id);
    await b.post(`/api/premium/rounds/${round.id}/submit`, { response: solve.lightTrail(item) });
    const [row] = await sql`SELECT completed_round_id FROM workout_items WHERE workout_id = ${round.workout.id} AND position = 1`;
    assert.equal(row.completed_round_id, round.id);
  });
});
