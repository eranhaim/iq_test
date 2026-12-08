/**
 * Signal or Hold: ten trials, six "G" (press when the target appears) and four
 * "N" (a distractor: hold). Each trial waits, shows a symbol, and opens a
 * response window that includes its onset and excludes its upper bound.
 *
 * Per trial, the first press decides: before onset → early; inside the window
 * → hit (G) or distractor press (N); none in the window → miss (G) or correct
 * hold (N). Later presses and presses between trials don't count.
 * Score = (hits + holds) / 10. Median reaction time from hits, shown from 3 hits.
 * Moving up also needs ≥5 hits, ≥3 holds and no early press in both rounds.
 */
import { check, isInt } from "./common.js";
import { median } from "./rng.js";

const LEVELS = {
  1: { windowMs: 1000, waitMs: [700, 1100], target: "arrowUp", distractors: ["circle"] },
  2: { windowMs: 850, waitMs: [550, 1300], target: "arrowUp", distractors: ["circle"] },
  3: { windowMs: 750, waitMs: [550, 1300], target: "arrowUp", distractors: ["arrowDown"] },
  4: { windowMs: 650, waitMs: [500, 1400], target: "stripedUp", distractors: ["hollowUp", "stripedDown"] },
  5: { windowMs: 550, waitMs: [450, 1450], target: "stripedUp", distractors: ["hollowUp", "stripedDown"] },
};

export const TIMING = { interTrialMs: 250 };
export const TRIALS = 10;
export const G_TRIALS = 6;

/** Reference wait for trial i (1..10): min + ((173 × i) mod (max − min + 1)). */
export const referenceWait = ([min, max], i) => min + ((173 * i) % (max - min + 1));

/** Builds trials from a G/N string; distractors alternate from the first kind (reference rule). */
function buildTrials(level, pattern, waits) {
  const spec = LEVELS[level];
  let n = 0;
  return pattern.split("").map((type, i) => ({
    type,
    symbol: type === "G" ? spec.target : spec.distractors[n++ % spec.distractors.length],
    waitMs: waits[i],
  }));
}

const ref = (id, level, pattern, presses, expected) => ({
  id,
  level,
  item: {
    level,
    windowMs: LEVELS[level].windowMs,
    trials: buildTrials(level, pattern, pattern.split("").map((_, i) => referenceWait(LEVELS[level].waitMs, i + 1))),
  },
  presses,
  expected,
});

/** Default input: press at 350 ms on each G, nothing on N; `override` replaces trials by index (0-based). */
function presses(pattern, override = {}) {
  return pattern.split("").map((t, i) => (i in override ? override[i] : t === "G" ? [350] : []));
}

const REFERENCE = [
  ref("R1A", 1, "GGNGNGGNGN", presses("GGNGNGGNGN"), { points: 10, median: 350 }),
  ref("R1B", 1, "GNGGNGNGGN", presses("GNGGNGNGGN", { 1: [300] }), { points: 9, falseAlarms: 1 }),
  ref("R2A", 2, "GGNGNGNGGN", presses("GGNGNGNGGN", { 0: [] }), { points: 9, misses: 1 }),
  ref("R2B", 2, "GNGNGGGNGN", presses("GNGNGGGNGN", { 0: [850] }), { points: 9, misses: 1 }),
  ref("R3A", 3, "GNGGNGGNGN", presses("GNGGNGGNGN", { 0: [-50, 350] }), { points: 9, early: 1 }),
  ref("R3B", 3, "NGGNGNGGGN", presses("NGGNGNGGGN", { 1: [350, 400] }), { points: 10, hits: 6 }),
  ref("R4A", 4, "GGNGNGNGGN", presses("GGNGNGNGGN").map(() => []), { points: 4, misses: 6, median: null }),
  ref("R4B", 4, "GNGGGNGNGN", "GNGGGNGNGN".split("").map(() => [350]), { points: 6, falseAlarms: 4 }),
  ref("R5A", 5, "NGGGNGNGGN", (() => {
    const times = [200, 250, 300, 400, 450, 500];
    let g = 0;
    return "NGGGNGNGGN".split("").map((t) => (t === "G" ? [times[g++]] : []));
  })(), { points: 10, median: 350 }),
  ref("R5B", 5, "GGNGGNGNGN", presses("GGNGGNGNGN", { 0: [549], 1: [550] }), { points: 9, hits: 5, misses: 1 }),
];

function validate(it) {
  const spec = LEVELS[it.level];
  if (!spec) return ["unknown level"];
  const errors = [];
  const types = it.trials.map((t) => t.type).join("");
  if (it.trials.length !== TRIALS) errors.push("ten trials");
  if (types.split("").filter((t) => t === "G").length !== G_TRIALS) errors.push("six G trials");
  if (/GGGG|NNNN/.test(types)) errors.push("four of the same type in a row");
  if (it.windowMs !== spec.windowMs) errors.push("window does not match level");
  for (const t of it.trials) {
    if (t.waitMs < spec.waitMs[0] || t.waitMs > spec.waitMs[1]) errors.push("wait out of range");
    if (t.type === "G" ? t.symbol !== spec.target : !spec.distractors.includes(t.symbol)) errors.push("wrong symbol");
  }
  if (spec.distractors.length === 2) {
    const counts = spec.distractors.map((d) => it.trials.filter((t) => t.symbol === d).length);
    if (counts[0] !== 2 || counts[1] !== 2) errors.push("distractors must split 2/2");
  }
  return [...new Set(errors)];
}

function generate(level, rng) {
  const spec = LEVELS[level];
  const types = rng.shuffle([..."GGGGGGNNNN"]);
  if (/GGGG|NNNN/.test(types.join(""))) return null;
  const kinds = rng.shuffle(spec.distractors.length === 2 ? [0, 0, 1, 1] : [0, 0, 0, 0]);
  let n = 0;
  const trials = types.map((type) => ({
    type,
    symbol: type === "G" ? spec.target : spec.distractors[kinds[n++]],
    waitMs: rng.int(spec.waitMs[0], spec.waitMs[1]),
  }));
  return { level, windowMs: spec.windowMs, trials };
}

const publicItem = (it) => ({ ...it, timing: TIMING });

/** Classifies one trial from its presses (ms from onset; negative = before onset). */
export function classify(trial, pressTimes, windowMs) {
  const first = pressTimes.find((t) => t < windowMs);
  if (first === undefined) return { outcome: trial.type === "G" ? "miss" : "hold" };
  if (first < 0) return { outcome: "early" };
  return trial.type === "G" ? { outcome: "hit", rt: first } : { outcome: "falseAlarm", rt: first };
}

/**
 * response: { trials: [{ presses: [ms, ...] }, ...] } — one entry per trial,
 * press times relative to the symbol's onset, in the order they happened.
 */
function score(it, response) {
  const list = response?.trials;
  check(Array.isArray(list) && list.length === it.trials.length, "one entry per trial");
  const results = it.trials.map((trial, i) => {
    const p = list[i]?.presses ?? [];
    check(Array.isArray(p) && p.length <= 50 && p.every((t) => isInt(t) && t > -10000 && t < 60000), "press times");
    return classify(trial, p, it.windowMs);
  });
  const count = (o) => results.filter((r) => r.outcome === o).length;
  const hits = count("hit");
  const holds = count("hold");
  const early = count("early");
  const rts = results.filter((r) => r.outcome === "hit").map((r) => r.rt);
  const points = hits + holds;
  return {
    points,
    max: TRIALS,
    raw: points / TRIALS,
    extraOk: hits >= 5 && holds >= 3 && early === 0,
    details: {
      hits,
      holds,
      early,
      misses: count("miss"),
      falseAlarms: count("falseAlarm"),
      medianRt: hits >= 3 ? median(rts) : null,
      outcomes: results.map((r) => r.outcome),
    },
  };
}

export default {
  id: "signalHold",
  category: "speed",
  timed: true,
  itemsPerRound: 1,
  scoringVersion: 1,
  contentVersion: 1,
  levels: LEVELS,
  reference: REFERENCE,
  generate,
  validate,
  publicItem,
  score,
  /** Results are compared per input method (touch, mouse, keyboard). */
  byInputMethod: true,
};
