/**
 * Rule Machine: three input→output examples, four candidate rules; pick the
 * one that fits every example. A round is four different items at one level;
 * one point per correct first answer. Moving up needs 4/4 in both rounds.
 * After each answer a shown example that rules out a wrong choice is given.
 *
 * Rules are small trees:
 *   { op: "add", n }            x + n (n < 0 subtracts)
 *   { op: "mul", n }            x × n
 *   { op: "id" }                x
 *   { op: "if", cond, then, else }   cond: "O" odd, "S" x < 5, "T" x > 4
 *   { op: "seq", steps: [r1, r2] }   r1, then r2 on its result
 */
import { BadResponse, check } from "./common.js";
import { range } from "./rng.js";

export const add = (n) => ({ op: "add", n });
export const mul = (n) => ({ op: "mul", n });
export const id = () => ({ op: "id" });
export const iff = (cond, a, b) => ({ op: "if", cond, then: a, else: b });
export const seq = (...steps) => ({ op: "seq", steps });

const COND = { O: (x) => x % 2 === 1, S: (x) => x < 5, T: (x) => x > 4 };

export function apply(rule, x) {
  switch (rule.op) {
    case "add":
      return x + rule.n;
    case "mul":
      return x * rule.n;
    case "id":
      return x;
    case "if":
      return COND[rule.cond](x) ? apply(rule.then, x) : apply(rule.else, x);
    case "seq":
      return rule.steps.reduce((v, step) => apply(step, v), x);
    default:
      throw new Error(`unknown rule ${rule.op}`);
  }
}

const DOMAIN = range(12);
/** A rule as a function on 1..12, for "distinct as functions". */
const signature = (rule) => DOMAIN.map((x) => apply(rule, x)).join(",");

/** The condition a rule branches on (top level or inside a two-step rule), or null. */
function branchCond(rule) {
  if (rule.op === "if") return rule.cond;
  if (rule.op === "seq") return rule.steps.map(branchCond).find(Boolean) ?? null;
  return null;
}

const LEVELS = {
  1: { family: "single operation" },
  2: { family: "single operation, wider range" },
  3: { family: "condition, simple operations" },
  4: { family: "condition that changes the operation type" },
  5: { family: "two steps" },
};
export const ITEMS_PER_ROUND = 4;

const refItem = (level, examples, options, answer) => ({
  level,
  examples: examples.map(([input, output]) => ({ input, output })),
  options: options.map((rule, i) => ({ id: "abcd"[i], rule })),
  answer,
});

const REFERENCE = [
  ["P1A", 1, [[1, 3], [3, 5], [6, 8]], [add(1), add(2), add(3), mul(2)], "b"],
  ["P1B", 1, [[1, 2], [4, 8], [5, 10]], [mul(2), add(1), add(4), mul(3)], "a"],
  ["P2A", 2, [[4, 1], [6, 3], [9, 6]], [add(-2), add(3), add(-3), id()], "c"],
  ["P2B", 2, [[1, 3], [3, 9], [5, 15]], [mul(2), add(6), add(2), mul(3)], "d"],
  ["P3A", 3, [[2, 1], [3, 4], [6, 5]], [add(1), iff("O", add(1), add(-1)), iff("O", add(-1), add(1)), add(-1)], "b"],
  ["P3B", 3, [[2, 4], [5, 3], [7, 5]], [iff("S", add(2), add(-2)), add(2), iff("S", add(-2), add(2)), add(-2)], "a"],
  ["P4A", 4, [[2, 5], [5, 10], [7, 14]], [mul(2), iff("O", add(3), mul(2)), iff("O", mul(2), add(3)), add(3)], "c"],
  // Corrected in the validated spec: 3→9 replaces 2→6, so only d fits.
  ["P4B", 4, [[3, 9], [5, 9], [8, 12]], [mul(3), add(4), iff("S", add(4), mul(3)), iff("S", mul(3), add(4))], "d"],
  ["P5A", 5, [[2, 4], [5, 12], [7, 16]],
    [seq(mul(2), add(1)), seq(iff("O", add(1), id()), mul(2)), mul(2), seq(iff("O", id(), add(1)), mul(2))], "b"],
  ["P5B", 5, [[2, 8], [5, 6], [8, 12]],
    [seq(iff("T", add(-2), add(2)), mul(2)), seq(mul(2), add(-2)), seq(iff("T", add(2), add(-2)), mul(2)), seq(mul(2), add(2))], "a"],
].map(([rid, level, examples, options, answer]) => ({ id: rid, level, item: refItem(level, examples, options, answer) }));

/** First shown example the rule gets wrong: { input, output, got }, or null. */
export function counterexample(it, rule) {
  for (const ex of it.examples) {
    const got = apply(rule, ex.input);
    if (got !== ex.output) return { input: ex.input, output: ex.output, got };
  }
  return null;
}

/** One item: fits exactly one option, each distractor is ruled out by a shown example, all branches shown. */
export function validateItem(it) {
  const errors = [];
  if (it.examples.length !== 3) errors.push("needs three examples");
  if (it.options.length !== 4) errors.push("needs four options");
  if (new Set(it.options.map((o) => o.id)).size !== 4) errors.push("option ids repeat");
  if (new Set(it.options.map((o) => signature(o.rule))).size !== 4) errors.push("two options are the same function on 1..12");
  const fitting = it.options.filter((o) => !counterexample(it, o.rule));
  if (fitting.length !== 1) errors.push(`${fitting.length} options fit the examples`);
  else if (fitting[0].id !== it.answer) errors.push("the answer does not fit");
  const correct = it.options.find((o) => o.id === it.answer);
  const cond = correct && branchCond(correct.rule);
  if (cond) {
    const sides = new Set(it.examples.map((ex) => COND[cond](ex.input)));
    if (sides.size !== 2) errors.push("examples do not cover both branches");
  }
  if (new Set(it.examples.map((ex) => ex.input)).size !== it.examples.length) errors.push("repeated input");
  return errors;
}

function validate(round) {
  if (!LEVELS[round.level]) return ["unknown level"];
  const items = round.items ?? [round];
  const errors = items.flatMap((it, i) => validateItem(it).map((e) => `item ${i + 1}: ${e}`));
  const answers = items.map((it) => signature(it.options.find((o) => o.id === it.answer)?.rule ?? id()));
  if (new Set(answers).size !== items.length) errors.push("two items share the same rule");
  return errors;
}

const nonZero = (rng, max) => (rng.next() < 0.5 ? -1 : 1) * rng.int(1, max);

/** Correct rule and plausible distractors for a level. */
function candidates(level, rng) {
  switch (level) {
    case 1: {
      const pool = [add(1), add(2), add(3), add(4), add(5), mul(2), mul(3)];
      const [correct, ...rest] = rng.sample(pool, 4);
      return { correct, distractors: rest };
    }
    case 2: {
      const correct = rng.pick([add(rng.int(5, 9)), add(-rng.int(1, 5)), mul(rng.int(3, 5))]);
      const pool = [add(rng.int(1, 9)), add(-rng.int(1, 5)), mul(rng.int(2, 5)), id(), add(rng.int(1, 9))];
      return { correct, distractors: rng.sample(pool, 3) };
    }
    case 3: {
      const cond = rng.pick(["O", "S", "T"]);
      const a = nonZero(rng, 4);
      let b = nonZero(rng, 4);
      if (b === a) b = -a;
      return {
        correct: iff(cond, add(a), add(b)),
        distractors: rng.sample([iff(cond, add(b), add(a)), add(a), add(b), iff(rng.pick(["O", "S", "T"].filter((c) => c !== cond)), add(a), add(b))], 3),
      };
    }
    case 4: {
      const cond = rng.pick(["O", "S", "T"]);
      const m = rng.int(2, 3);
      const n = nonZero(rng, 5);
      const [p, q] = rng.next() < 0.5 ? [mul(m), add(n)] : [add(n), mul(m)];
      return { correct: iff(cond, p, q), distractors: rng.sample([iff(cond, q, p), mul(m), add(n), add(n + 1)], 3) };
    }
    default: {
      const m = rng.int(2, 3);
      if (rng.next() < 0.6) {
        const cond = rng.pick(["O", "S", "T"]);
        const a = rng.pick([1, 2, -1, -2]);
        const b = rng.pick([0, 1, 2, -1, -2].filter((v) => v !== a));
        const step = (v) => (v === 0 ? id() : add(v));
        return {
          correct: seq(iff(cond, step(a), step(b)), mul(m)),
          distractors: rng.sample([seq(iff(cond, step(b), step(a)), mul(m)), mul(m), seq(mul(m), add(a)), seq(mul(m), add(m * b))], 3),
        };
      }
      const n = nonZero(rng, 4);
      return {
        correct: seq(mul(m), add(n)),
        distractors: rng.sample([seq(add(n), mul(m)), mul(m), seq(mul(m), add(-n)), seq(mul(m + 1), add(n)), add(n * 2)], 3),
      };
    }
  }
}

/** One item, or null when this draw can't make a valid one. */
export function generateItem(level, rng) {
  const { correct, distractors } = candidates(level, rng);
  const rules = [correct, ...distractors];
  if (new Set(rules.map(signature)).size !== 4) return null;
  for (let tries = 0; tries < 30; tries += 1) {
    const inputs = rng.sample(DOMAIN, 3).sort((x, y) => x - y);
    const examples = inputs.map((input) => ({ input, output: apply(correct, input) }));
    if (examples.some((ex) => ex.output < 0)) continue;
    const shuffled = rng.shuffle(rules);
    const it = {
      level,
      examples,
      options: shuffled.map((rule, i) => ({ id: "abcd"[i], rule })),
      answer: "abcd"[shuffled.indexOf(correct)],
    };
    if (!validateItem(it).length) return it;
  }
  return null;
}

/** A round: four items with four different correct rules. */
function generate(level, rng) {
  const items = [];
  for (let i = 0; i < 40 && items.length < ITEMS_PER_ROUND; i += 1) {
    const it = generateItem(level, rng.fork(`item${i}`));
    if (!it) continue;
    const sig = signature(it.options.find((o) => o.id === it.answer).rule);
    if (items.some((x) => signature(x.options.find((o) => o.id === x.answer).rule) === sig)) continue;
    items.push(it);
  }
  return items.length === ITEMS_PER_ROUND ? { level, items } : null;
}

const publicItem = (round) => ({
  level: round.level,
  items: round.items.map((it) => ({ examples: it.examples, options: it.options })),
});

/** Feedback for one answer (no state): correct?, and a counterexample for a wrong pick. */
export function answerItem(it, choice) {
  const option = it.options.find((o) => o.id === choice);
  if (!option) throw new BadResponse("unknown option");
  const correct = choice === it.answer;
  return {
    choice,
    correct,
    answer: it.answer,
    counterexample: correct ? null : counterexample(it, option.rule),
  };
}

/** response: { answers: [optionId × 4] } — the first answer given to each item. */
function score(round, response) {
  const answers = response?.answers;
  check(Array.isArray(answers) && answers.length === round.items.length, "answer every item");
  const results = round.items.map((it, i) => answerItem(it, answers[i]));
  const correct = results.filter((r) => r.correct).length;
  const total = round.items.length;
  return {
    points: correct,
    max: total,
    raw: correct / total,
    extraOk: correct === total,
    details: { correct, total, items: results },
  };
}

/** Fallback pool: reference items at a level, grouped into a round when there are enough. */
export default {
  id: "ruleMachine",
  category: "logic",
  timed: false,
  itemsPerRound: ITEMS_PER_ROUND,
  scoringVersion: 1,
  contentVersion: 1,
  levels: LEVELS,
  reference: REFERENCE,
  generate,
  validate,
  publicItem,
  score,
  answerItem,
};
