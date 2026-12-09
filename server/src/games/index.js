/**
 * The seven premium games and how a round's content is made.
 *
 * A round is rebuilt from (game, level, seed, content version): the generator
 * gets up to 100 tries to make an item that passes the game's validator, then
 * falls back to a curated pool at the same level. Every item is validated
 * before it is shown.
 */
import dockScan from "./dockScan.js";
import launchOrder from "./launchOrder.js";
import lightTrail from "./lightTrail.js";
import ruleMachine from "./ruleMachine.js";
import { makeRng } from "./rng.js";
import shiftedWindow from "./shiftedWindow.js";
import signalHold from "./signalHold.js";
import sumTrail from "./sumTrail.js";

export const GAMES = { lightTrail, shiftedWindow, launchOrder, ruleMachine, sumTrail, dockScan, signalHold };
export const GAME_IDS = Object.keys(GAMES);
export const MODES = ["standard"];
export const MAX_TRIES = 100;

export const isGame = (id) => Object.hasOwn(GAMES, id);

/** Rule Machine rounds need four items; the pool adds items made from fixed seeds and checked. */
const POOL_SIZE = 4;
const poolCache = new Map();

/** Curated items at a level: the reference items, plus fixed-seed extras for Rule Machine. */
export function curatedPool(gameId, level) {
  const key = `${gameId}:${level}`;
  if (poolCache.has(key)) return poolCache.get(key);
  const game = GAMES[gameId];
  let pool;
  if (gameId === "ruleMachine") {
    // Rounds of four items with four different rules, reference items first.
    const queue = game.reference.filter((r) => r.level === level).map((r) => r.item);
    pool = [];
    let round = [];
    for (let i = 0; pool.length < 2 && i < 500; i += 1) {
      if (!queue.length) {
        const extra = game.generate(level, makeRng(`pool:${level}:${i}`));
        if (extra) queue.push(...extra.items);
        continue;
      }
      const candidate = { level, items: [...round, queue.shift()] };
      if (game.validate(candidate).length) continue;
      round = candidate.items;
      if (round.length === POOL_SIZE) {
        pool.push({ level, items: round });
        round = [];
      }
    }
  } else {
    pool = game.reference.filter((r) => r.level === level).map((r) => r.item);
  }
  poolCache.set(key, pool);
  return pool;
}

/**
 * The item(s) for a round. `ctx` carries what a generator may need about the
 * user (Light Trail: their recent sequences at this level).
 * Returns { item, source: "generated" | "fallback", tries }.
 */
export function buildRound(gameId, level, seed, ctx = {}) {
  const game = GAMES[gameId];
  const rng = makeRng(`${gameId}:${level}:${game.contentVersion}:${seed}`);
  for (let tries = 1; tries <= MAX_TRIES; tries += 1) {
    const item = game.generate(level, rng.fork(`try${tries}`), ctx);
    if (item && !game.validate(item).length) return { item, source: "generated", tries };
  }
  const pool = curatedPool(gameId, level);
  const item = pool[makeRng(`fallback:${seed}`).int(0, pool.length - 1)];
  return { item: structuredClone(item), source: "fallback", tries: MAX_TRIES };
}

/** The unscored guided example: a level 1 reference item (Rule Machine: one item). */
export function tutorialItem(gameId) {
  const game = GAMES[gameId];
  const first = game.reference.find((r) => r.level === 1).item;
  return structuredClone(gameId === "ruleMachine" ? { level: 1, items: [first] } : first);
}
