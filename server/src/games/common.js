/**
 * Rules shared by every game (docs/specs/premium-games-validated.txt,
 * "common rules"): what a valid response looks like, and the difficulty
 * recommendation.
 */

/** A response the server cannot score (wrong shape, out of range, incomplete). */
export class BadResponse extends Error {
  constructor(message) {
    super(message);
    this.code = "bad_response";
  }
}

export const check = (condition, message) => {
  if (!condition) throw new BadResponse(message);
};

export const isInt = (value) => Number.isInteger(value);

/** A list of distinct integers, each in [1, max]. */
export function cellList(value, max, { maxLength = max, label = "cells" } = {}) {
  check(Array.isArray(value), `${label} must be a list`);
  check(value.length <= maxLength, `too many ${label}`);
  check(value.every((v) => isInt(v) && v >= 1 && v <= max), `${label} out of range`);
  check(new Set(value).size === value.length, `duplicate ${label}`);
  return value;
}

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 5;
export const UP_THRESHOLD = 0.8;
export const DOWN_THRESHOLD = 0.6;

/**
 * Difficulty recommendation from a level's valid scored rounds, oldest first,
 * since the current streak started (a manual level or mode choice starts a new
 * one). Each round: { raw (0..1, unrounded), extraOk (the game's extra
 * condition for moving up) }.
 *
 * - two in a row with raw >= 0.8 and the extra condition met: suggest up;
 * - two in a row below 0.6: suggest down;
 * - 0.6 to under 0.8 resets both streaks;
 * - >= 0.8 without the extra condition resets the up streak.
 * Never outside levels 1..5. Returns { offer: "up" | "down" | null, upStreak, downStreak }.
 */
export function recommend(level, rounds) {
  let up = 0;
  let down = 0;
  for (const { raw, extraOk } of rounds) {
    if (raw >= UP_THRESHOLD) {
      down = 0;
      up = extraOk ? up + 1 : 0;
    } else if (raw < DOWN_THRESHOLD) {
      up = 0;
      down += 1;
    } else {
      up = 0;
      down = 0;
    }
  }
  let offer = null;
  if (up >= 2 && level < MAX_LEVEL) offer = "up";
  else if (down >= 2 && level > MIN_LEVEL) offer = "down";
  return { offer, upStreak: up, downStreak: down };
}
