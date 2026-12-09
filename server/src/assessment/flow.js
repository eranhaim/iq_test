/**
 * Pure assessment logic: item order, choice shuffling, what the browser may
 * see at each step, memory timing checks and scoring. No database here.
 */
import crypto from "node:crypto";
import { CHOICE_IDS, DOMAINS } from "./content.js";

/** A domain's result is reported only with at least this share of its items valid. */
export const MIN_VALID_SHARE = 0.6;
/** Extra time a memory exposure may take (network, slow devices) before it is void. */
export const EXPOSURE_GRACE_MS = 20_000;
/** An exposure reported as finished sooner than this share of its length is void. */
export const EXPOSURE_MIN_SHARE = 0.8;

/**
 * Items in presentation order: one from each domain in turn (authoring order
 * within a domain, which runs from easier to harder). Withdrawn items are
 * left out.
 */
export function itemOrder(bank) {
  const byDomain = DOMAINS.map((d) => bank.items.filter((it) => it.domain === d && it.scored));
  const order = [];
  for (let i = 0; byDomain.some((list) => i < list.length); i++) {
    for (const list of byDomain) if (i < list.length) order.push(list[i].id);
  }
  return order;
}

/** A fresh random A-D order for each item (crypto RNG; stored with the session). */
export function choiceOrders(order, randomInt = crypto.randomInt) {
  const out = {};
  for (const id of order) {
    const ids = [...CHOICE_IDS];
    for (let i = ids.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    out[id] = ids;
  }
  return out;
}

export const isMemory = (item) => item.visual?.type === "memory_grid";

/** How long a memory exposure lasts, stimulus plus mask, in ms. */
export function exposureMs(visual) {
  const n = visual.stimulus.length;
  const shown =
    visual.presentation === "order"
      ? n * visual.tile_ms + (n - 1) * visual.gap_ms
      : visual.exposure_ms;
  return shown + visual.mask_ms;
}

/** Is a finished exposure believable? Returns null if so, or the reason it is void. */
export function exposureProblem(visual, startedAt, now) {
  const elapsed = now.getTime() - startedAt.getTime();
  const expected = exposureMs(visual);
  if (elapsed < expected * EXPOSURE_MIN_SHARE) return "too_short";
  if (elapsed > expected + EXPOSURE_GRACE_MS) return "too_long";
  return null;
}

function timing(visual) {
  return {
    tileMs: visual.tile_ms ?? null,
    gapMs: visual.gap_ms ?? null,
    exposureMs: visual.exposure_ms ?? null,
    maskMs: visual.mask_ms,
  };
}

/** The choices in this session's display order. */
function choices(item, lang, order) {
  return order.map((id) => ({ id, text: item.text[lang].choices[id] }));
}

/** Option boards keyed by choice id (authoring order is A-D). */
function optionBoards(visual) {
  return Object.fromEntries(CHOICE_IDS.map((id, i) => [id, visual.options[i]]));
}

/** Is this the first item of its memory mode in the session (practice comes first)? */
export function firstOfMode(bank, order, position) {
  const mode = bank.byId.get(order[position]).visual.presentation;
  return !order.slice(0, position).some((id) => {
    const it = bank.byId.get(id);
    return isMemory(it) && it.visual.presentation === mode;
  });
}

/**
 * What the browser may see for the item at `position`. Never the key, never
 * a later item, and for a memory item: first only its format and timing,
 * the stimulus only from the exposure call, and the question only after the
 * exposure has finished.
 */
export function publicStep(bank, session, response) {
  const position = session.position;
  const id = session.item_order[position];
  const item = bank.byId.get(id);
  const lang = session.lang;
  const base = { position, total: session.item_order.length, itemId: id, domain: item.domain };
  const order = session.choice_orders[id];

  if (isMemory(item)) {
    const v = item.visual;
    if (!response || response.status === "presented") {
      return {
        ...base,
        kind: "memory",
        phase: "ready",
        visual: { type: "memory_grid", size: v.size, presentation: v.presentation, timing: timing(v), cells: v.stimulus.length },
        firstOfMode: firstOfMode(bank, session.item_order, position),
      };
    }
    return {
      ...base,
      kind: "memory",
      phase: "question",
      prompt: item.text[lang].prompt,
      choices: choices(item, lang, order),
      visual: { type: "memory_grid", size: v.size, presentation: v.presentation, options: optionBoards(v) },
    };
  }

  let visual = null;
  if (item.visual?.type === "grid_transform") {
    visual = { type: "grid_transform", size: item.visual.size, marked: item.visual.marked, options: optionBoards(item.visual) };
  } else if (item.visual?.type === "shape_transitions") {
    visual = { type: "shape_transitions", pairs: item.visual.pairs };
  }
  return { ...base, kind: "choice", prompt: item.text[lang].prompt, choices: choices(item, lang, order), visual };
}

/**
 * Scores the responses of a finished session. Invalid items are left out of
 * the denominator. A domain with fewer than MIN_VALID_SHARE of its items valid
 * is reported as insufficient instead of as a share.
 */
export function score(bank, order, responses) {
  const byItem = new Map(responses.map((r) => [r.item_id, r]));
  const domains = {};
  let correct = 0;
  let valid = 0;
  let invalid = 0;
  for (const d of DOMAINS) domains[d] = { correct: 0, valid: 0, total: 0 };
  for (const id of order) {
    const item = bank.byId.get(id);
    const r = byItem.get(id);
    const d = domains[item.domain];
    d.total++;
    if (!r || r.status === "invalid") {
      invalid++;
      continue;
    }
    d.valid++;
    valid++;
    if (r.correct) {
      d.correct++;
      correct++;
    }
  }
  for (const d of Object.values(domains)) d.sufficient = d.valid >= Math.ceil(d.total * MIN_VALID_SHARE);
  return { correct, valid, invalid, domains };
}
