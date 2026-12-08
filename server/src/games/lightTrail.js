/**
 * Light Trail Recall: watch tiles light up one at a time, then select them in
 * the same order. Score = tiles in the correct sequence position / length.
 */
import { check, cellList } from "./common.js";
import { range } from "./rng.js";

const LEVELS = {
  1: { rows: 3, cols: 3, length: 3 },
  2: { rows: 3, cols: 3, length: 4 },
  3: { rows: 3, cols: 3, length: 5 },
  4: { rows: 4, cols: 4, length: 6 },
  5: { rows: 4, cols: 4, length: 7 },
};

export const TIMING = { litMs: 450, gapMs: 150, unlockDelayMs: 500 };

const item = (level, sequence) => ({ level, ...LEVELS[level], sequence });

const REFERENCE = [
  ["M1A", 1, [1, 5, 9]],
  ["M1B", 1, [2, 4, 8]],
  ["M2A", 2, [1, 4, 5, 8]],
  ["M2B", 2, [3, 6, 2, 7]],
  ["M3A", 3, [2, 5, 1, 7, 9]],
  ["M3B", 3, [4, 8, 6, 3, 1]],
  ["M4A", 4, [1, 6, 11, 15, 9, 3]],
  ["M4B", 4, [4, 8, 7, 10, 13, 16]],
  ["M5A", 5, [2, 5, 10, 14, 11, 7, 16]],
  ["M5B", 5, [3, 8, 12, 15, 6, 1, 9]],
].map(([id, level, sequence]) => ({ id, level, item: item(level, sequence) }));

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function validate(it) {
  const errors = [];
  const spec = LEVELS[it.level];
  if (!spec) return ["unknown level"];
  if (it.rows !== spec.rows || it.cols !== spec.cols) errors.push("grid does not match level");
  if (it.sequence.length !== spec.length) errors.push("length does not match level");
  const cells = spec.rows * spec.cols;
  if (!it.sequence.every((c) => Number.isInteger(c) && c >= 1 && c <= cells)) errors.push("cell out of range");
  if (new Set(it.sequence).size !== it.sequence.length) errors.push("repeated cell");
  return errors;
}

/** `ctx.recent`: sequences from the user's last 5 items at this level. */
function generate(level, rng, ctx = {}) {
  const spec = LEVELS[level];
  const sequence = rng.sample(range(spec.rows * spec.cols), spec.length);
  const reversed = [...sequence].reverse();
  const recent = ctx.recent ?? [];
  if (recent.some((r) => same(r, sequence) || same(r, reversed))) return null;
  return item(level, sequence);
}

const publicItem = (it) => ({ ...it, timing: TIMING });

/** response: { selections: [cell, ...] } — exactly `length` distinct tiles. */
function score(it, response) {
  const picks = cellList(response?.selections, it.rows * it.cols, { label: "selections" });
  check(picks.length === it.sequence.length, "select every tile before checking");
  const correct = picks.filter((cell, i) => cell === it.sequence[i]).length;
  const total = it.sequence.length;
  return {
    points: correct,
    max: total,
    raw: correct / total,
    extraOk: true,
    details: { correct, total, selections: picks, sequence: it.sequence },
  };
}

export default {
  id: "lightTrail",
  category: "memory",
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
  recentKey: (it) => it.sequence,
};
