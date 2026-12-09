/**
 * Sum Trail: build a path from S to E through orthogonal neighbours, never
 * revisiting a tile, with exactly `length` tiles (S and E included) adding up
 * to `target`. 1 point for any such path, 0 otherwise. Any valid path counts,
 * not only the one the item was built from.
 */
import { check, isInt } from "./common.js";
import { range } from "./rng.js";

const LEVELS = {
  1: { size: 3, length: 3, negatives: false },
  2: { size: 3, length: 4, negatives: false },
  3: { size: 4, length: 5, negatives: false },
  4: { size: 4, length: 6, negatives: true },
  5: { size: 4, length: 7, negatives: true },
};

export function neighbours(cell, size) {
  const r = Math.floor((cell - 1) / size);
  const c = (cell - 1) % size;
  const out = [];
  if (r > 0) out.push(cell - size);
  if (r < size - 1) out.push(cell + size);
  if (c > 0) out.push(cell - 1);
  if (c < size - 1) out.push(cell + 1);
  return out;
}

/** Every valid path (list of cells) from start to end with the right length and sum. */
export function allSolutions(it) {
  const out = [];
  const path = [it.start];
  const seen = new Set(path);
  const walk = (cell, sum) => {
    if (path.length === it.length) {
      if (cell === it.end && sum === it.target) out.push([...path]);
      return;
    }
    if (cell === it.end) return; // E must be the last tile
    for (const next of neighbours(cell, it.size)) {
      if (seen.has(next)) continue;
      seen.add(next);
      path.push(next);
      walk(next, sum + it.board[next - 1]);
      path.pop();
      seen.delete(next);
    }
  };
  walk(it.start, it.board[it.start - 1]);
  return out;
}

/** Why a submitted path is not a solution, or null if it is one. */
export function pathProblem(it, path) {
  if (path[0] !== it.start) return "start";
  if (path[path.length - 1] !== it.end) return "end";
  if (path.length !== it.length) return "length";
  for (let i = 1; i < path.length; i += 1) {
    if (!neighbours(path[i - 1], it.size).includes(path[i])) return "step";
  }
  if (path.slice(0, -1).includes(it.end)) return "end";
  if (pathSum(it, path) !== it.target) return "sum";
  return null;
}

export const pathSum = (it, path) => path.reduce((s, cell) => s + it.board[cell - 1], 0);

const ref = (id, level, rows, [start, end, length, target], example, solutionCount) => {
  const board = rows.split("/").flatMap((row) => row.trim().split(/\s+/).map(Number));
  const size = LEVELS[level].size;
  return { id, level, item: { level, size, board, start, end, length, target }, example, solutionCount };
};

const REFERENCE = [
  ref("S1A", 1, "1 2 3/4 1 2/2 3 4", [1, 3, 3, 6], [1, 2, 3], 1),
  ref("S1B", 1, "2 3 1/1 4 2/3 2 1", [1, 5, 3, 7], [1, 4, 5], 1),
  ref("S2A", 2, "2 3 4/4 2 1/1 3 2", [1, 6, 4, 8], [1, 2, 5, 6], 1),
  ref("S2B", 2, "3 1 2/2 5 4/1 2 3", [1, 8, 4, 12], [1, 4, 5, 8], 1),
  ref("S3A", 3, "2 3 1 4/1 4 2 3/3 1 5 2/4 2 1 3", [1, 11, 5, 16], [1, 2, 6, 7, 11], 1),
  ref("S3B", 3, "1 4 2 3/2 3 1 4/3 2 4 1/4 1 3 2", [1, 11, 5, 12], [1, 5, 6, 10, 11], 3),
  ref("S4A", 4, "3 -1 4 2/2 3 -2 1/1 2 3 4/4 1 2 3", [1, 12, 6, 11], [1, 2, 3, 7, 11, 12], 2),
  ref("S4B", 4, "2 4 -2 1/1 3 2 4/2 -1 4 3/3 2 1 4", [1, 10, 6, 9], [1, 2, 3, 7, 11, 10], 2),
  ref("S5A", 5, "4 -2 3 1/2 3 -1 4/1 -3 5 2/3 2 1 4", [1, 14, 7, 8], [1, 2, 3, 7, 11, 10, 14], 3),
  ref("S5B", 5, "3 2 -3 4/1 -2 4 2/4 3 -1 3/2 1 2 5", [1, 16, 7, 13], [1, 2, 3, 7, 11, 12, 16], 5),
];

function validate(it) {
  const spec = LEVELS[it.level];
  if (!spec) return ["unknown level"];
  const errors = [];
  const cells = spec.size * spec.size;
  if (it.size !== spec.size || it.length !== spec.length) errors.push("settings do not match level");
  if (it.board.length !== cells || !it.board.every(isInt)) errors.push("board");
  if (!spec.negatives && it.board.some((v) => v <= 0)) errors.push("levels 1-3 use positive values only");
  if (it.start === it.end) errors.push("start equals end");
  const sols = allSolutions(it);
  if (!sols.length) errors.push("no solution");
  if (spec.negatives && !sols.some((p) => p.some((cell) => it.board[cell - 1] < 0))) {
    errors.push("no solution passes through a negative tile");
  }
  return errors;
}

/** A random self-avoiding path of `length` tiles, or null if it walks into a corner. */
function randomPath(rng, size, length) {
  const path = [rng.int(1, size * size)];
  while (path.length < length) {
    const options = neighbours(path[path.length - 1], size).filter((c) => !path.includes(c));
    if (!options.length) return null;
    path.push(rng.pick(options));
  }
  return path;
}

/** Path first, then values, then the target from the path's sum; checked by full search. */
function generate(level, rng) {
  const spec = LEVELS[level];
  const path = randomPath(rng, spec.size, spec.length);
  if (!path) return null;
  const board = range(spec.size * spec.size).map(() =>
    spec.negatives ? rng.pick([-3, -2, -1, 1, 2, 3, 4, 5]) : rng.int(1, 5));
  if (spec.negatives && !path.some((c) => board[c - 1] < 0)) {
    board[path[rng.int(1, path.length - 2) ] - 1] = -rng.int(1, 3);
  }
  const it = {
    level,
    size: spec.size,
    board,
    start: path[0],
    end: path[path.length - 1],
    length: spec.length,
    target: path.reduce((s, c) => s + board[c - 1], 0),
  };
  return validate(it).length ? null : it;
}

const publicItem = (it) => it;

/** response: { path: [cell, ...] } — a full path from S to E. */
function score(it, response) {
  const path = response?.path;
  const cells = it.size * it.size;
  check(Array.isArray(path) && path.length >= 2 && path.length <= cells, "path");
  check(path.every((c) => isInt(c) && c >= 1 && c <= cells) && new Set(path).size === path.length, "path cells");
  const problem = pathProblem(it, path);
  const ok = problem === null;
  return {
    points: ok ? 1 : 0,
    max: 1,
    raw: ok ? 1 : 0,
    extraOk: true,
    details: { solved: ok, problem, path, sum: pathSum(it, path), target: it.target, length: it.length },
  };
}

export default {
  id: "sumTrail",
  category: "numbers",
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
