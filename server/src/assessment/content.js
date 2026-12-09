/**
 * Private assessment content: questions in five languages, shared visual
 * stimuli and the answer key. None of it is in the repository or the site
 * bundle. The server reads it from ASSESSMENT_CONTENT_DIR, a directory laid
 * out like the two private packages, extracted side by side:
 *
 *   assessment/{he,en,es,ru,it}.json     questions and choices (no key)
 *   assessment/visuals.shared.json       stimuli (grids, shapes, memory)
 *   PRIVATE_INTERNAL/assessment-solutions.json   answer key
 *
 * Everything is validated on load. If the content is missing or invalid the
 * assessment is unavailable and the API says so (503 assessment_unavailable);
 * it never falls back to other questions or to a made-up score. A language
 * whose file is missing or invalid is simply not offered.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const LOCALES = ["he", "en", "es", "ru", "it"];
/** Domain ids in the content, in report order. */
export const DOMAINS = ["LOG", "NUM", "ABS", "SPA", "MEM", "VER"];
export const CHOICE_IDS = ["A", "B", "C", "D"];
const VISUAL_TYPES = new Set(["shape_transitions", "grid_transform", "memory_grid"]);

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const isText = (s) => typeof s === "string" && s.trim().length > 0 && s.length <= 4000;

function cellsOk(cells, size, { min = 1, max = size * size } = {}) {
  return (
    Array.isArray(cells) &&
    cells.length >= min &&
    cells.length <= max &&
    cells.every((c) => isInt(c, 1, size * size))
  );
}

/** Problems with one visual stimulus, as strings (empty when valid). */
export function visualErrors(v) {
  const e = [];
  if (!v || !VISUAL_TYPES.has(v.type)) return ["unknown visual type"];
  if (v.type === "grid_transform") {
    if (!isInt(v.size, 2, 6)) e.push("grid size");
    if (!cellsOk(v.marked, v.size)) e.push("marked cells");
    if (!Array.isArray(v.options) || v.options.length !== 4 || !v.options.every((o) => cellsOk(o, v.size, { min: 0 })))
      e.push("options");
  } else if (v.type === "memory_grid") {
    if (!isInt(v.size, 2, 6)) e.push("grid size");
    if (v.presentation !== "order" && v.presentation !== "set") e.push("presentation");
    if (!cellsOk(v.stimulus, v.size)) e.push("stimulus");
    if (!Array.isArray(v.options) || v.options.length !== 4 || !v.options.every((o) => cellsOk(o, v.size)))
      e.push("options");
    if (v.presentation === "order" && (!isInt(v.tile_ms, 100, 5000) || !isInt(v.gap_ms, 0, 5000))) e.push("order timing");
    if (v.presentation === "set" && !isInt(v.exposure_ms, 200, 20000)) e.push("set timing");
    if (!isInt(v.mask_ms, 0, 5000)) e.push("mask timing");
  } else if (v.type === "shape_transitions") {
    const tuple = (t) => Array.isArray(t) && t.length === 3 && isInt(t[0], 0, 2) && isInt(t[1], 0, 1) && isInt(t[2], 1, 3);
    if (!Array.isArray(v.pairs) || v.pairs.length < 1 || v.pairs.length > 4) e.push("pairs");
    else if (!v.pairs.every((p) => Array.isArray(p) && p.length === 2 && tuple(p[0]) && tuple(p[1]))) e.push("pair shape");
  }
  return e;
}

/** Problems with one locale's item list compared with the answer key. */
function localeErrors(file, keyItems, visuals) {
  const e = [];
  if (!file || !Array.isArray(file.items)) return ["no items"];
  if (file.items.length !== keyItems.length) e.push(`expected ${keyItems.length} items, found ${file.items.length}`);
  file.items.forEach((it, i) => {
    const key = keyItems[i];
    const where = it?.id ?? `#${i + 1}`;
    if (!key || it.id !== key.id) return e.push(`${where}: id or order differs from the key`);
    if (it.revision !== key.revision) e.push(`${where}: revision differs from the key`);
    if (!DOMAINS.includes(it.domain)) e.push(`${where}: unknown domain`);
    if (!isText(it.prompt)) e.push(`${where}: prompt`);
    const ids = (it.choices ?? []).map((c) => c.id);
    if (ids.join() !== CHOICE_IDS.join()) e.push(`${where}: choices must be A-D`);
    const texts = (it.choices ?? []).map((c) => (isText(c.text) ? c.text.trim() : null));
    if (texts.some((t) => !t) || new Set(texts).size !== texts.length) e.push(`${where}: choice texts`);
    if (it.visual_ref != null && !visuals.has(it.visual_ref)) e.push(`${where}: missing visual`);
    if (it.domain === "MEM" && visuals.get(it.visual_ref)?.type !== "memory_grid") e.push(`${where}: memory item without memory stimulus`);
  });
  return e;
}

/**
 * Loads and validates the content in `dir`. Returns
 *   { ok: true, bank } or { ok: false, reason, errors }.
 * `bank.items` is in authoring order; each item has id, revision, domain,
 * difficulty, answer, scored, visual, and text[locale] = { prompt, choices }.
 */
export function loadContent(dir) {
  if (!dir) return { ok: false, reason: "not_configured", errors: ["ASSESSMENT_CONTENT_DIR is not set"] };
  const solutionsFile = path.join(dir, "PRIVATE_INTERNAL", "assessment-solutions.json");
  const visualsFile = path.join(dir, "assessment", "visuals.shared.json");
  let solutions, visualsDoc;
  try {
    solutions = readJson(solutionsFile);
    visualsDoc = readJson(visualsFile);
  } catch (err) {
    return { ok: false, reason: "unreadable", errors: [`cannot read the answer key or visuals: ${err.code ?? err.name}`] };
  }

  const errors = [];
  const keyItems = Array.isArray(solutions.items) ? solutions.items : [];
  if (keyItems.length === 0) errors.push("answer key has no items");
  const seen = new Set();
  for (const k of keyItems) {
    if (typeof k.id !== "string" || seen.has(k.id)) errors.push(`key: duplicate or missing id ${k.id}`);
    seen.add(k.id);
    if (!CHOICE_IDS.includes(k.answer_id)) errors.push(`${k.id}: answer must be A-D`);
    if (!Number.isInteger(k.revision)) errors.push(`${k.id}: revision`);
  }

  const visuals = new Map();
  for (const v of visualsDoc.items ?? []) {
    const problems = visualErrors(v.visual);
    if (problems.length) errors.push(`${v.id}: visual ${problems.join(", ")}`);
    visuals.set(v.id, v.visual);
  }
  if (errors.length) return { ok: false, reason: "invalid", errors };

  const text = {};
  const localeProblems = {};
  for (const locale of LOCALES) {
    const file = path.join(dir, "assessment", `${locale}.json`);
    let doc;
    try {
      doc = readJson(file);
    } catch {
      localeProblems[locale] = ["missing or unreadable"];
      continue;
    }
    const problems = localeErrors(doc, keyItems, visuals);
    if (doc.locale !== locale) problems.push("locale tag differs from file name");
    if (problems.length) localeProblems[locale] = problems;
    else text[locale] = doc;
  }
  const locales = LOCALES.filter((l) => text[l]);
  if (locales.length === 0) return { ok: false, reason: "invalid", errors: ["no language passed validation"], localeProblems };

  // Domain coverage, from the first valid locale (all agree with the key).
  const base = text[locales[0]].items;
  const counts = Object.fromEntries(DOMAINS.map((d) => [d, base.filter((i) => i.domain === d).length]));
  if (DOMAINS.some((d) => counts[d] === 0)) {
    return { ok: false, reason: "invalid", errors: ["every domain needs at least one item"], localeProblems };
  }

  // The version names the content exactly: a change to any file is a new version.
  const hash = crypto.createHash("sha256");
  for (const f of [solutionsFile, visualsFile, ...locales.map((l) => path.join(dir, "assessment", `${l}.json`))]) {
    hash.update(fs.readFileSync(f));
  }
  const contentHash = hash.digest("hex").slice(0, 16);

  const items = keyItems.map((k, i) => ({
    id: k.id,
    revision: k.revision,
    domain: base[i].domain,
    difficulty: base[i].difficulty ?? null,
    answer: k.answer_id,
    // A key entry may withdraw an item (scored: false): shown never, counted never.
    scored: k.scored !== false,
    visual: base[i].visual_ref ? visuals.get(base[i].visual_ref) : null,
    text: Object.fromEntries(
      locales.map((l) => {
        const it = text[l].items[i];
        return [l, { prompt: it.prompt, choices: Object.fromEntries(it.choices.map((c) => [c.id, c.text])) }];
      }),
    ),
  }));

  return {
    ok: true,
    bank: {
      version: `reasoning-${solutions.version ?? "1"}`,
      contentHash,
      locales,
      localeProblems,
      domainCounts: counts,
      items,
      byId: new Map(items.map((it) => [it.id, it])),
    },
  };
}

let cached = null;

/** The loaded content (cached after the first call; tests can reset it). */
export function getBank() {
  if (!cached) cached = loadContent(process.env.ASSESSMENT_CONTENT_DIR || "");
  return cached;
}

export function resetBank() {
  cached = null;
}
