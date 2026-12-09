/**
 * The seven games without a database: all 70 reference challenges from
 * docs/specs/premium-games-validated.txt, the scoring checks the spec gives,
 * the difficulty recommendation, and randomized checks of every generator.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { recommend } from "../src/games/common.js";
import dockScan, { targetCells } from "../src/games/dockScan.js";
import { GAMES, GAME_IDS, MAX_TRIES, buildRound, curatedPool, tutorialItem } from "../src/games/index.js";
import launchOrder, { solutions } from "../src/games/launchOrder.js";
import lightTrail from "../src/games/lightTrail.js";
import ruleMachine, { apply, counterexample } from "../src/games/ruleMachine.js";
import { makeRng, newSeed } from "../src/games/rng.js";
import shiftedWindow, { changedCells } from "../src/games/shiftedWindow.js";
import signalHold, { referenceWait } from "../src/games/signalHold.js";
import sumTrail, { allSolutions } from "../src/games/sumTrail.js";

const LEVELS = [1, 2, 3, 4, 5];

test("70 reference challenges: 10 per game, 2 per level", () => {
  let total = 0;
  for (const id of GAME_IDS) {
    const refs = GAMES[id].reference;
    assert.equal(refs.length, 10, id);
    for (const level of LEVELS) assert.equal(refs.filter((r) => r.level === level).length, 2, `${id} L${level}`);
    total += refs.length;
  }
  assert.equal(total, 70);
});

test("every reference item passes its game's validator", () => {
  for (const id of GAME_IDS) {
    for (const r of GAMES[id].reference) {
      assert.deepEqual(GAMES[id].validate(r.item), [], `${r.id}`);
    }
  }
});

describe("Light Trail Recall", () => {
  test("each reference sequence scores full with itself", () => {
    for (const r of lightTrail.reference) {
      const s = lightTrail.score(r.item, { selections: r.item.sequence });
      assert.equal(s.raw, 1, r.id);
      assert.equal(s.max, r.item.sequence.length);
    }
  });
  test("M2A: 1-5-4-8 scores 2/4", () => {
    const m2a = lightTrail.reference.find((r) => r.id === "M2A").item;
    const s = lightTrail.score(m2a, { selections: [1, 5, 4, 8] });
    assert.equal(s.points, 2);
    assert.equal(s.max, 4);
  });
  test("grid and length per level", () => {
    const want = { 1: [9, 3], 2: [9, 4], 3: [9, 5], 4: [16, 6], 5: [16, 7] };
    for (const r of lightTrail.reference) {
      assert.deepEqual([r.item.rows * r.item.cols, r.item.sequence.length], want[r.level], r.id);
    }
  });
  test("a check before every tile is chosen, or a repeated tile, is refused", () => {
    const m1a = lightTrail.reference[0].item;
    assert.throws(() => lightTrail.score(m1a, { selections: [1, 5] }), /select every tile/);
    assert.throws(() => lightTrail.score(m1a, { selections: [1, 1, 9] }), /duplicate/);
    assert.throws(() => lightTrail.score(m1a, { selections: [1, 5, 10] }), /out of range/);
  });
  test("rejects a sequence equal to, or the reverse of, one of the last five", () => {
    const seq = lightTrail.generate(2, makeRng("a")).sequence;
    let blocked = 0;
    for (let i = 0; i < 300; i += 1) {
      const it = lightTrail.generate(2, makeRng("a"), { recent: [[...seq].reverse()] });
      if (it === null) blocked += 1;
    }
    assert.equal(blocked, 300, "the same seed makes the same sequence, whose reverse is recent");
    const fresh = buildRound("lightTrail", 2, "a", { recent: [seq, [...seq].reverse()] });
    assert.notDeepEqual(fresh.item.sequence, seq);
    assert.notDeepEqual(fresh.item.sequence, [...seq].reverse());
  });
});

describe("Shifted Window", () => {
  const byId = Object.fromEntries(shiftedWindow.reference.map((r) => [r.id, r]));
  test("each reference board differs in exactly the listed cells", () => {
    for (const r of shiftedWindow.reference) {
      assert.deepEqual(changedCells(r.item), r.changed, r.id);
      assert.equal(shiftedWindow.score(r.item, { marks: r.changed }).raw, 1, r.id);
    }
  });
  test("V4A: marking {2,5,12} gives 2 hits, 1 false mark, 1 miss, 1/3", () => {
    const s = shiftedWindow.score(byId.V4A.item, { marks: [2, 5, 12] });
    assert.equal(s.details.hits, 2);
    assert.equal(s.details.falseMarks, 1);
    assert.equal(s.details.misses, 1);
    assert.equal(s.points, 1);
    assert.equal(s.max, 3);
    assert.equal(s.extraOk, false);
  });
  test("an empty answer scores zero; more than K marks is refused", () => {
    assert.equal(shiftedWindow.score(byId.V2A.item, { marks: [] }).raw, 0);
    assert.throws(() => shiftedWindow.score(byId.V2A.item, { marks: [1, 2, 3] }), /too many/);
  });
  test("levels: grid, exposure and K", () => {
    const want = { 1: [6, 3000, 1], 2: [8, 2800, 2], 3: [9, 2500, 2], 4: [12, 2300, 3], 5: [16, 2100, 4] };
    for (const r of shiftedWindow.reference) {
      assert.deepEqual([r.item.before.length, r.item.exposureMs, r.item.k], want[r.level], r.id);
    }
  });
});

describe("Launch Order", () => {
  test("each reference puzzle has exactly the listed solution, and every clue is needed", () => {
    for (const r of launchOrder.reference) {
      const sols = solutions(r.item.cards, r.item.clues);
      assert.deepEqual(sols, [r.solution], r.id);
      assert.equal(launchOrder.score(r.item, { order: r.solution }).raw, 1, r.id);
    }
  });
  test("L2A: CABD scores 2/3 and names D<B as violated", () => {
    const l2a = launchOrder.reference.find((r) => r.id === "L2A").item;
    const s = launchOrder.score(l2a, { order: ["C", "A", "B", "D"] });
    assert.equal(s.points, 2);
    assert.equal(s.max, 3);
    assert.deepEqual(s.details.violated, ["D<B"]);
    assert.equal(s.extraOk, false);
  });
  test("a missing or repeated card blocks the answer", () => {
    const l1a = launchOrder.reference[0].item;
    assert.throws(() => launchOrder.score(l1a, { order: ["A", "B", "C"] }), /every card/);
    assert.throws(() => launchOrder.score(l1a, { order: ["A", "B", "C", "C"] }), /exactly once/);
    assert.throws(() => launchOrder.score(l1a, { order: ["A", "B", "C", "E"] }), /exactly once/);
  });
  test("an item with a clue that isn't needed fails validation", () => {
    const l1a = structuredClone(launchOrder.reference[0].item);
    l1a.clues.push({ t: "<", a: "A", b: "D" });
    assert.match(launchOrder.validate(l1a).join(), /not needed/);
  });
});

describe("Rule Machine", () => {
  const byId = Object.fromEntries(ruleMachine.reference.map((r) => [r.id, r]));
  test("each reference item has exactly the listed answer", () => {
    for (const r of ruleMachine.reference) {
      const fitting = r.item.options.filter((o) => !counterexample(r.item, o.rule)).map((o) => o.id);
      assert.deepEqual(fitting, [r.item.answer], r.id);
    }
  });
  test("P4B (corrected): outputs per option on 3, 5, 8", () => {
    const p4b = byId.P4B.item;
    const outputs = p4b.options.map((o) => [3, 5, 8].map((x) => apply(o.rule, x)).join(","));
    assert.deepEqual(outputs, ["9,15,24", "7,9,12", "7,15,24", "9,9,12"]);
    assert.equal(p4b.answer, "d");
    const fb = ruleMachine.answerItem(p4b, "b");
    assert.equal(fb.correct, false);
    assert.deepEqual(fb.counterexample, { input: 3, output: 9, got: 7 });
  });
  test("a correct answer has no counterexample; a round scores first answers", () => {
    const round = { level: 1, items: [byId.P1A.item, byId.P1B.item, byId.P2A.item, byId.P2B.item] };
    assert.equal(ruleMachine.answerItem(byId.P1A.item, "b").counterexample, null);
    const s = ruleMachine.score(round, { answers: ["b", "a", "c", "a"] });
    assert.equal(s.points, 3);
    assert.equal(s.max, 4);
    assert.equal(s.extraOk, false);
    assert.equal(ruleMachine.score(round, { answers: ["b", "a", "c", "d"] }).extraOk, true);
  });
  test("an unknown option is refused", () => {
    assert.throws(() => ruleMachine.answerItem(byId.P1A.item, "z"), /unknown option/);
  });
  test("rule families per level", () => {
    const top = (it) => it.options.find((o) => o.id === it.answer).rule;
    for (const level of LEVELS) {
      for (let i = 0; i < 40; i += 1) {
        const { item } = buildRound("ruleMachine", level, `fam${i}`);
        for (const it of item.items) {
          const rule = top(it);
          if (level <= 2) assert.ok(["add", "mul", "id"].includes(rule.op), `L${level} single op`);
          if (level === 3) assert.ok(rule.op === "if" && rule.then.op === "add" && rule.else.op === "add", "L3");
          if (level === 4) assert.ok(rule.op === "if" && rule.then.op !== rule.else.op, "L4 changes op type");
          if (level === 5) assert.equal(rule.op, "seq", "L5 two steps");
        }
      }
    }
  });
});

describe("Sum Trail", () => {
  const byId = Object.fromEntries(sumTrail.reference.map((r) => [r.id, r]));
  test("each reference example path scores, and the solution count matches", () => {
    for (const r of sumTrail.reference) {
      assert.equal(sumTrail.score(r.item, { path: r.example }).raw, 1, r.id);
      assert.equal(allSolutions(r.item).length, r.solutionCount, `${r.id} solutions`);
    }
  });
  test("S3B: another valid path, 1-2-3-7-11 (sum 12), is accepted", () => {
    assert.equal(sumTrail.score(byId.S3B.item, { path: [1, 2, 3, 7, 11] }).raw, 1);
  });
  test("S2A: full path 1-4-5-6 sums to 9 and scores 0", () => {
    const s = sumTrail.score(byId.S2A.item, { path: [1, 4, 5, 6] });
    assert.equal(s.raw, 0);
    assert.equal(s.details.sum, 9);
    assert.equal(s.details.problem, "sum");
  });
  test("S5A: an intermediate sum above the target is fine", () => {
    const it = byId.S5A.item;
    const path = byId.S5A.example;
    const partials = path.map((_, i) => path.slice(0, i + 1).reduce((s, c) => s + it.board[c - 1], 0));
    assert.ok(partials.some((p) => p > it.target));
    assert.equal(sumTrail.score(it, { path }).raw, 1);
  });
  test("diagonal steps, wrong length and wrong ends score 0", () => {
    const it = byId.S1A.item;
    assert.equal(sumTrail.score(it, { path: [1, 5, 3] }).details.problem, "step");
    assert.equal(sumTrail.score(it, { path: [1, 2] }).details.problem, "end");
    assert.equal(sumTrail.score(it, { path: [2, 3] }).details.problem, "start");
  });
  test("levels 4-5: some solution passes through a negative tile", () => {
    for (const r of sumTrail.reference.filter((x) => x.level >= 4)) {
      assert.ok(allSolutions(r.item).some((p) => p.some((c) => r.item.board[c - 1] < 0)), r.id);
    }
  });
});

describe("Dock Scan", () => {
  const byId = Object.fromEntries(dockScan.reference.map((r) => [r.id, r]));
  test("each reference board's targets are the listed cells", () => {
    for (const r of dockScan.reference) {
      assert.deepEqual(targetCells(r.item), r.targets, r.id);
      assert.equal(dockScan.score(r.item, { marks: r.targets }).raw, 1, r.id);
    }
  });
  test("A1A: marking {1,2} scores 25%", () => {
    assert.equal(dockScan.score(byId.A1A.item, { marks: [1, 2] }).raw, 0.25);
  });
  test("marking every tile scores 0; an empty answer is allowed and scores 0", () => {
    for (const r of dockScan.reference) {
      const all = r.item.board.map((_, i) => i + 1);
      assert.equal(dockScan.score(r.item, { marks: all }).raw, 0, r.id);
    }
    assert.equal(dockScan.score(byId.A3B.item, { marks: [] }).raw, 0);
  });
  test("false marks block moving up", () => {
    assert.equal(dockScan.score(byId.A4B.item, { marks: [4, 10, 12, 1] }).extraOk, false);
    assert.equal(dockScan.score(byId.A4B.item, { marks: [4, 10] }).extraOk, true);
  });
});

describe("Signal or Hold", () => {
  test("reference results", () => {
    for (const r of signalHold.reference) {
      const s = signalHold.score(r.item, { trials: r.presses.map((p) => ({ presses: p })) });
      assert.equal(s.points, r.expected.points, r.id);
      if ("median" in r.expected) assert.equal(s.details.medianRt, r.expected.median, `${r.id} median`);
      for (const k of ["hits", "misses", "early", "falseAlarms"]) {
        if (k in r.expected) assert.equal(s.details[k], r.expected[k], `${r.id} ${k}`);
      }
    }
  });
  test("R3B: a second press in the same trial counts once", () => {
    const r = signalHold.reference.find((x) => x.id === "R3B");
    const s = signalHold.score(r.item, { trials: r.presses.map((p) => ({ presses: p })) });
    assert.equal(s.details.hits, 6);
  });
  test("reference waits follow min + ((173 × i) mod (max − min + 1))", () => {
    const r = signalHold.reference.find((x) => x.id === "R1A");
    assert.deepEqual(r.item.trials.map((t) => t.waitMs), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => referenceWait([700, 1100], i)));
    assert.equal(r.item.trials[0].waitMs, 700 + (173 % 401));
  });
  test("levels 4-5: distractors alternate from hollow up", () => {
    const r = signalHold.reference.find((x) => x.id === "R4A");
    assert.deepEqual(r.item.trials.filter((t) => t.type === "N").map((t) => t.symbol), ["hollowUp", "stripedDown", "hollowUp", "stripedDown"]);
  });
  test("extra condition for moving up: ≥5 hits, ≥3 holds, no early press", () => {
    const r1a = signalHold.reference[0];
    const ok = signalHold.score(r1a.item, { trials: r1a.presses.map((p) => ({ presses: p })) });
    assert.equal(ok.extraOk, true);
    const early = signalHold.reference.find((x) => x.id === "R3A");
    const s = signalHold.score(early.item, { trials: early.presses.map((p) => ({ presses: p })) });
    assert.equal(s.raw, 0.9);
    assert.equal(s.extraOk, false);
  });
  test("malformed responses are refused", () => {
    const it = signalHold.reference[0].item;
    assert.throws(() => signalHold.score(it, { trials: [] }), /one entry per trial/);
    assert.throws(() => signalHold.score(it, { trials: it.trials.map(() => ({ presses: ["x"] })) }), /press times/);
  });
});

describe("difficulty recommendation", () => {
  const r = (raw, extraOk = true) => ({ raw, extraOk });
  test("two in a row at ≥80% with the extra condition: up", () => {
    assert.equal(recommend(2, [r(0.8), r(1)]).offer, "up");
    assert.equal(recommend(2, [r(0.79999), r(1)]).offer, null, "raw, unrounded");
  });
  test("two in a row below 60%: down", () => {
    assert.equal(recommend(3, [r(0.5), r(0.2)]).offer, "down");
  });
  test("60% to under 80% resets both streaks", () => {
    assert.equal(recommend(3, [r(0.9), r(0.7), r(0.9)]).offer, null);
    assert.equal(recommend(3, [r(0.5), r(0.6), r(0.5)]).offer, null);
  });
  test("≥80% without the extra condition resets the up streak", () => {
    assert.equal(recommend(3, [r(0.9), r(0.9, false)]).offer, null);
    assert.equal(recommend(3, [r(0.9, false), r(0.9), r(0.9)]).offer, "up");
  });
  test("bounded to levels 1-5", () => {
    assert.equal(recommend(5, [r(1), r(1)]).offer, null);
    assert.equal(recommend(1, [r(0), r(0)]).offer, null);
  });
});

describe("generation (randomized)", () => {
  const N = 150;
  for (const id of GAME_IDS) {
    test(`${id}: ${N} random seeds per level make valid, scorable items`, () => {
      const game = GAMES[id];
      for (const level of LEVELS) {
        let fallbacks = 0;
        for (let i = 0; i < N; i += 1) {
          const seed = newSeed();
          const { item, source } = buildRound(id, level, seed);
          if (source === "fallback") fallbacks += 1;
          assert.deepEqual(game.validate(item), [], `${id} L${level} seed ${seed}`);
          assert.equal(item.level, level);
          // Same seed, same item.
          assert.deepEqual(buildRound(id, level, seed).item, item);
        }
        assert.ok(fallbacks <= N * 0.02, `${id} L${level}: ${fallbacks} fallbacks`);
      }
    });
  }

  test("properties of generated content", () => {
    for (let i = 0; i < 200; i += 1) {
      for (const level of LEVELS) {
        const seed = `p${i}`;
        const sw = buildRound("shiftedWindow", level, seed).item;
        const counts = [0, 1, 2, 3].map((s) => sw.before.filter((x) => x === s).length);
        assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, "balanced symbols");
        assert.equal(changedCells(sw).length, sw.k);

        const lo = buildRound("launchOrder", level, seed).item;
        assert.equal(solutions(lo.cards, lo.clues).length, 1);

        const st = buildRound("sumTrail", level, seed).item;
        assert.ok(allSolutions(st).length >= 1);

        const ds = buildRound("dockScan", level, seed).item;
        const k = targetCells(ds).length;
        assert.ok(k >= dockScan.levels[level].targets[0] && k <= dockScan.levels[level].targets[1], "target count");

        const sh = buildRound("signalHold", level, seed).item;
        assert.equal(sh.trials.filter((t) => t.type === "G").length, 6);

        const rm = buildRound("ruleMachine", level, seed).item;
        assert.equal(rm.items.length, 4);
        for (const it of rm.items) {
          assert.ok(it.options.every((o) => o.id === it.answer || counterexample(it, o.rule)), "every distractor ruled out");
        }
      }
    }
  });

  test("Rule Machine option order varies, so the answer's position is not fixed", () => {
    const positions = new Set();
    for (let i = 0; i < 50; i += 1) {
      for (const it of buildRound("ruleMachine", 1, `o${i}`).item.items) positions.add(it.answer);
    }
    assert.equal(positions.size, 4);
  });

  test("curated fallback pools are valid and non-empty at every level", () => {
    for (const id of GAME_IDS) {
      for (const level of LEVELS) {
        const pool = curatedPool(id, level);
        assert.ok(pool.length >= 1, `${id} L${level}`);
        for (const item of pool) assert.deepEqual(GAMES[id].validate(item), [], `${id} L${level} pool`);
      }
    }
    // Rule Machine needs at least four validated items per level.
    for (const level of LEVELS) {
      const rounds = curatedPool("ruleMachine", level);
      assert.ok(rounds.length >= 2 && rounds.every((r) => r.items.length === 4), `L${level}`);
    }
  });

  test("the fallback is used when the generator can't succeed in 100 tries", () => {
    const original = GAMES.lightTrail.generate;
    GAMES.lightTrail.generate = () => null;
    try {
      const { item, source, tries } = buildRound("lightTrail", 3, "x");
      assert.equal(source, "fallback");
      assert.equal(tries, MAX_TRIES);
      assert.ok(lightTrail.reference.some((r) => r.level === 3 && r.item.sequence.join() === item.sequence.join()));
    } finally {
      GAMES.lightTrail.generate = original;
    }
  });

  test("tutorial items are level 1 reference items", () => {
    for (const id of GAME_IDS) {
      const item = tutorialItem(id);
      assert.equal(item.level, 1);
      assert.deepEqual(GAMES[id].validate(item), [], id);
    }
  });
});
