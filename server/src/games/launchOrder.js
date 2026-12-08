/**
 * Launch Order: place every card once so that all clues hold. Exactly one
 * order satisfies the clues, and each clue is needed for that.
 * Score = clues satisfied / clues. Moving up needs two full solutions in a row.
 *
 * Clues: "A<B" A before B · "A~B" A next to B · "A+B" A immediately before B ·
 * "A=1" A first.
 */
import { check } from "./common.js";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

/**
 * cards: how many; types: clue types allowed; required: types every item must
 * use; maxClues: upper bound on the clue count.
 */
const LEVELS = {
  1: { cards: 4, types: ["<"], required: ["<"], maxClues: 3 },
  2: { cards: 4, types: ["=", "~", "<"], required: ["=", "~"], maxClues: 3 },
  3: { cards: 5, types: ["=", "~", "<"], required: ["=", "~", "<"], maxClues: 4 },
  4: { cards: 5, types: ["=", "~", "+", "<"], required: ["=", "~", "+"], maxClues: 4 },
  5: { cards: 6, types: ["=", "~", "+", "<"], required: ["=", "~", "+", "<"], maxClues: 5 },
};

export function parseClue(text) {
  const m = /^([A-F])([<~+=])([A-F1])$/.exec(text);
  if (!m) throw new Error(`bad clue ${text}`);
  return m[2] === "=" ? { t: "=", a: m[1], pos: Number(m[3]) } : { t: m[2], a: m[1], b: m[3] };
}

export const clueText = (c) => (c.t === "=" ? `${c.a}=${c.pos}` : `${c.a}${c.t}${c.b}`);

/** Does `order` (array of letters) satisfy clue `c`? */
export function holds(c, order) {
  const ia = order.indexOf(c.a);
  if (c.t === "=") return ia === c.pos - 1;
  const ib = order.indexOf(c.b);
  if (c.t === "<") return ia < ib;
  if (c.t === "~") return Math.abs(ia - ib) === 1;
  return ib === ia + 1; // "+"
}

function permutations(list) {
  if (list.length <= 1) return [list];
  const out = [];
  list.forEach((x, i) => {
    for (const rest of permutations([...list.slice(0, i), ...list.slice(i + 1)])) out.push([x, ...rest]);
  });
  return out;
}

const PERMS = new Map([4, 5, 6].map((n) => [n, permutations(LETTERS.slice(0, n))]));

export const solutions = (cards, clues) =>
  PERMS.get(cards).filter((order) => clues.every((c) => holds(c, order)));

const ref = (id, level, clues, solution) => ({
  id,
  level,
  item: { level, cards: LEVELS[level].cards, clues: clues.map(parseClue) },
  solution: solution.split(""),
});

const REFERENCE = [
  ref("L1A", 1, ["A<B", "B<C", "C<D"], "ABCD"),
  ref("L1B", 1, ["B<C", "C<A", "A<D"], "BCAD"),
  ref("L2A", 2, ["C=1", "A~C", "D<B"], "CADB"),
  ref("L2B", 2, ["D=1", "B~D", "A<C"], "DBAC"),
  ref("L3A", 3, ["B=1", "D~B", "A<C", "C<E"], "BDACE"),
  ref("L3B", 3, ["C=1", "E~C", "B<A", "A<D"], "CEBAD"),
  ref("L4A", 4, ["D=1", "A~D", "B+E", "E<C"], "DABEC"),
  ref("L4B", 4, ["E=1", "B~E", "A+D", "D<C"], "EBADC"),
  ref("L5A", 5, ["C=1", "F~C", "A+D", "D<B", "B<E"], "CFADBE"),
  ref("L5B", 5, ["E=1", "B~E", "C+F", "F<A", "A<D"], "EBCFAD"),
];

/** Unique solution, and removing any single clue opens another solution. */
function validate(it) {
  const spec = LEVELS[it.level];
  if (!spec) return ["unknown level"];
  const errors = [];
  if (it.cards !== spec.cards) errors.push("card count does not match level");
  const letters = LETTERS.slice(0, it.cards);
  for (const c of it.clues) {
    if (!letters.includes(c.a) || (c.t !== "=" && (!letters.includes(c.b) || c.a === c.b))) errors.push("clue names an unknown card");
  }
  if (errors.length) return errors;
  if (solutions(it.cards, it.clues).length !== 1) errors.push("not exactly one solution");
  it.clues.forEach((_, i) => {
    const without = it.clues.filter((__, j) => j !== i);
    if (solutions(it.cards, without).length < 2) errors.push(`clue ${clueText(it.clues[i])} is not needed`);
  });
  return errors;
}

/** Every clue of the allowed types that holds in `order`. */
function trueClues(order, types) {
  const out = [];
  for (const a of order) {
    if (types.includes("=") && order.indexOf(a) === 0) out.push({ t: "=", a, pos: 1 });
    for (const b of order) {
      if (a === b) continue;
      for (const t of ["<", "~", "+"]) {
        if (!types.includes(t)) continue;
        if (t === "~" && a > b) continue; // "A~B" and "B~A" say the same
        const c = { t, a, b };
        if (holds(c, order)) out.push(c);
      }
    }
  }
  return out;
}

/**
 * Pick a target order, add true clues (one of each required type first) until
 * the order is the only solution, then drop clues that aren't needed. Rejected
 * if a required type was dropped or there are too many clues.
 */
function generate(level, rng) {
  const spec = LEVELS[level];
  const order = rng.shuffle(LETTERS.slice(0, spec.cards));
  const pool = rng.shuffle(trueClues(order, spec.types));
  const clues = [];
  for (const t of spec.required) {
    const c = pool.find((x) => x.t === t && !clues.includes(x));
    if (!c) return null;
    clues.push(c);
  }
  for (const c of pool) {
    if (solutions(spec.cards, clues).length === 1) break;
    if (!clues.includes(c)) clues.push(c);
  }
  if (solutions(spec.cards, clues).length !== 1) return null;
  for (const c of rng.shuffle(clues)) {
    const without = clues.filter((x) => x !== c);
    if (solutions(spec.cards, without).length === 1) clues.splice(clues.indexOf(c), 1);
  }
  if (clues.length > spec.maxClues) return null;
  if (!spec.required.every((t) => clues.some((c) => c.t === t))) return null;
  // "=" first, then the order they were drawn in: keeps anchors on top.
  clues.sort((x, y) => (x.t === "=" ? -1 : 0) - (y.t === "=" ? -1 : 0));
  return { level, cards: spec.cards, clues };
}

const publicItem = (it) => ({ ...it, letters: LETTERS.slice(0, it.cards) });

/** response: { order: ["C", "A", ...] } — every card exactly once. */
function score(it, response) {
  const order = response?.order;
  const letters = LETTERS.slice(0, it.cards);
  check(Array.isArray(order) && order.length === it.cards, "place every card");
  check(order.every((x) => letters.includes(x)) && new Set(order).size === it.cards, "each card exactly once");
  const results = it.clues.map((c) => ({ clue: clueText(c), met: holds(c, order) }));
  const met = results.filter((r) => r.met).length;
  const total = it.clues.length;
  return {
    points: met,
    max: total,
    raw: met / total,
    extraOk: met === total,
    details: { met, total, order, clues: results, violated: results.filter((r) => !r.met).map((r) => r.clue) },
  };
}

export default {
  id: "launchOrder",
  category: "logic",
  timed: false,
  itemsPerRound: 1,
  scoringVersion: 1,
  contentVersion: 1,
  levels: LEVELS,
  reference: REFERENCE,
  generate,
  validate,
  publicItem,
  score,
};
