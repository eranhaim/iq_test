/**
 * Shifted Window: study a board, a blank, then a second board where exactly K
 * tiles changed symbol. Mark up to K tiles. Score = max(0, hits − false marks) / K.
 * Moving up also needs zero false marks in both rounds.
 *
 * Symbols: 0 circle, 1 triangle, 2 square, 3 diamond.
 */
import { cellList } from "./common.js";
import { range } from "./rng.js";

export const SYMBOLS = ["circle", "triangle", "square", "diamond"];

const LEVELS = {
  1: { rows: 2, cols: 3, exposureMs: 3000, k: 1 },
  2: { rows: 2, cols: 4, exposureMs: 2800, k: 2 },
  3: { rows: 3, cols: 3, exposureMs: 2500, k: 2 },
  4: { rows: 3, cols: 4, exposureMs: 2300, k: 3 },
  5: { rows: 4, cols: 4, exposureMs: 2100, k: 4 },
};

export const TIMING = { blankMs: 400 };

/** Reference boards: board 1 cycles 0..3 from O; listed cells advance one symbol. */
function referenceItem(level, o, changed) {
  const spec = LEVELS[level];
  const before = range(spec.rows * spec.cols).map((cell) => (o + cell - 1) % 4);
  const after = before.map((s, i) => (changed.includes(i + 1) ? (s + 1) % 4 : s));
  return { level, ...spec, before, after };
}

const REFERENCE = [
  ["V1A", 1, 0, [2]],
  ["V1B", 1, 1, [5]],
  ["V2A", 2, 2, [2, 7]],
  ["V2B", 2, 3, [4, 5]],
  ["V3A", 3, 0, [1, 8]],
  ["V3B", 3, 2, [3, 6]],
  ["V4A", 4, 1, [2, 7, 12]],
  ["V4B", 4, 3, [4, 5, 10]],
  ["V5A", 5, 0, [1, 6, 11, 16]],
  ["V5B", 5, 2, [3, 8, 9, 14]],
].map(([id, level, o, changed]) => ({ id, level, item: referenceItem(level, o, changed), changed }));

export const changedCells = (it) =>
  it.before.map((s, i) => (s !== it.after[i] ? i + 1 : null)).filter(Boolean);

function validate(it) {
  const spec = LEVELS[it.level];
  if (!spec) return ["unknown level"];
  const errors = [];
  const cells = spec.rows * spec.cols;
  if (it.rows !== spec.rows || it.cols !== spec.cols || it.k !== spec.k || it.exposureMs !== spec.exposureMs) {
    errors.push("settings do not match level");
  }
  if (it.before.length !== cells || it.after.length !== cells) errors.push("board size");
  const ok = (s) => Number.isInteger(s) && s >= 0 && s <= 3;
  if (!it.before.every(ok) || !it.after.every(ok)) errors.push("unknown symbol");
  if (changedCells(it).length !== spec.k) errors.push("number of changes is not K");
  return errors;
}

/** Balanced layout (symbol counts differ by at most 1); K distinct cells change. */
function generate(level, rng) {
  const spec = LEVELS[level];
  const cells = spec.rows * spec.cols;
  const start = rng.int(0, 3);
  const before = rng.shuffle(range(cells).map((i) => (start + i) % 4));
  const after = [...before];
  for (const cell of rng.sample(range(cells), spec.k)) {
    const others = [0, 1, 2, 3].filter((s) => s !== before[cell - 1]);
    after[cell - 1] = rng.pick(others);
  }
  return { level, ...spec, before, after };
}

const publicItem = (it) => ({ ...it, timing: TIMING });

/** response: { marks: [cell, ...] } — up to K distinct tiles, may be empty. */
function score(it, response) {
  const marks = cellList(response?.marks ?? [], it.rows * it.cols, { maxLength: it.k, label: "marks" });
  const changed = changedCells(it);
  const hits = marks.filter((m) => changed.includes(m)).length;
  const falseMarks = marks.length - hits;
  const misses = it.k - hits;
  const points = Math.max(0, hits - falseMarks);
  return {
    points,
    max: it.k,
    raw: points / it.k,
    extraOk: falseMarks === 0,
    details: { hits, falseMarks, misses, changes: it.k, marks, changed },
  };
}

export default {
  id: "shiftedWindow",
  category: "attention",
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
};
