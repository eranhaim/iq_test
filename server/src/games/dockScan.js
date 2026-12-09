/**
 * Dock Scan: mark every striped triangle; the number of targets is not shown
 * and an empty answer is allowed. Score = max(0, hits/targets − false/distractors).
 * Moving up also needs zero false marks in both rounds.
 *
 * Symbols: 0 hollow circle, 1 striped triangle (the target), 2 hollow
 * triangle (same shape), 3 striped circle (same fill).
 */
import { cellList } from "./common.js";
import { range } from "./rng.js";

export const TARGET = 1;
export const SYMBOLS = [
  { shape: "circle", fill: "hollow" },
  { shape: "triangle", fill: "striped" },
  { shape: "triangle", fill: "hollow" },
  { shape: "circle", fill: "striped" },
];

const LEVELS = {
  1: { rows: 2, cols: 3, targets: [2, 2], distractors: [2] },
  2: { rows: 2, cols: 4, targets: [1, 1], distractors: [0, 2, 3] },
  3: { rows: 3, cols: 3, targets: [1, 2], distractors: [0, 2, 3] },
  4: { rows: 3, cols: 4, targets: [2, 3], distractors: [0, 2, 3] },
  5: { rows: 4, cols: 4, targets: [3, 4], distractors: [0, 2, 3] },
};

const ref = (id, level, board, targets) => ({
  id,
  level,
  item: { level, rows: LEVELS[level].rows, cols: LEVELS[level].cols, board: board.split("").map(Number) },
  targets,
});

const REFERENCE = [
  ref("A1A", 1, "121222", [1, 3]),
  ref("A1B", 1, "212212", [2, 5]),
  ref("A2A", 2, "03120322", [3]),
  ref("A2B", 2, "23030212", [7]),
  ref("A3A", 3, "132302132", [1, 7]),
  ref("A3B", 3, "203132302", [4]),
  ref("A4A", 4, "231203213203", [3, 8]),
  ref("A4B", 4, "320132023101", [4, 10, 12]),
  ref("A5A", 5, "2312032132031203", [3, 8, 13]),
  ref("A5B", 5, "3201320231013201", [4, 10, 12, 16]),
];

export const targetCells = (it) => it.board.map((s, i) => (s === TARGET ? i + 1 : null)).filter(Boolean);

function validate(it) {
  const spec = LEVELS[it.level];
  if (!spec) return ["unknown level"];
  const errors = [];
  if (it.rows !== spec.rows || it.cols !== spec.cols || it.board.length !== spec.rows * spec.cols) errors.push("board size");
  if (!it.board.every((s) => [0, 1, 2, 3].includes(s))) errors.push("unknown symbol");
  const k = targetCells(it).length;
  if (k < 1) errors.push("no target");
  if (k === it.board.length) errors.push("no distractor");
  const used = new Set(it.board.filter((s) => s !== TARGET));
  if (it.level === 1 && [...used].some((s) => s !== 2)) errors.push("level 1 uses only same-shape distractors");
  if (it.level > 1 && !(used.has(2) && used.has(3))) errors.push("needs both same-shape and same-fill distractors");
  return errors;
}

/** Live items: target count in the level's range; distractors of the allowed kinds. */
function generate(level, rng) {
  const spec = LEVELS[level];
  const cells = spec.rows * spec.cols;
  const k = rng.int(spec.targets[0], spec.targets[1]);
  const fillers = range(cells - k).map((i) =>
    // Guarantee both close kinds from level 2 on, then any allowed kind.
    level > 1 && i < 2 ? [2, 3][i] : rng.pick(spec.distractors));
  const board = rng.shuffle([...Array(k).fill(TARGET), ...fillers]);
  const it = { level, rows: spec.rows, cols: spec.cols, board };
  return validate(it).length ? null : it;
}

const publicItem = (it) => it;

/** response: { marks: [cell, ...] } — any number of distinct tiles, may be empty. */
function score(it, response) {
  const marks = cellList(response?.marks ?? [], it.board.length, { label: "marks" });
  const targets = targetCells(it);
  const k = targets.length;
  const d = it.board.length - k;
  const hits = marks.filter((m) => targets.includes(m)).length;
  const falseMarks = marks.length - hits;
  const raw = Math.max(0, hits / k - falseMarks / d);
  return {
    points: raw,
    max: 1,
    raw,
    extraOk: falseMarks === 0,
    details: { hits, targets: k, falseMarks, distractors: d, misses: k - hits, marks, targetCells: targets },
  };
}

export default {
  id: "dockScan",
  category: "attention",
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
