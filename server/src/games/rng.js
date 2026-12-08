/**
 * Seeded randomness for item generation. The same seed always gives the same
 * sequence, so a round can be rebuilt from (game, level, seed, content
 * version). Not for anything security-related.
 */
import crypto from "node:crypto";

/** A new random seed for a round (hex string). */
export const newSeed = () => crypto.randomBytes(8).toString("hex");

/** 32-bit hash of a string (FNV-1a), to turn a seed string into PRNG state. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A deterministic random source: mulberry32 seeded from `seed`. */
export function makeRng(seed) {
  let state = hash(String(seed));
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    next,
    /** Integer in [min, max], both included. */
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    /** `count` distinct values from `list`, in random order. */
    sample: (list, count) => rng.shuffle(list).slice(0, count),
    /** A child source, so one round's sub-items don't shift each other. */
    fork: (label) => makeRng(`${seed}:${label}`),
  };
  return rng;
}

/** 1..n */
export const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

export const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
