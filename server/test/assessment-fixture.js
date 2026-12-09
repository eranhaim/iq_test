/**
 * Synthetic assessment content for tests, in the same layout as the private
 * packages. Nothing here comes from the real question bank: prompts are
 * placeholders and the "key" is a fixed pattern.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const FIXTURE_LOCALES = ["he", "en", "es", "ru", "it"];
const DOMAINS = ["LOG", "NUM", "ABS", "SPA", "MEM", "VER"];

/** The synthetic answer for an item: cycles A, B, C, D by item number. */
export const answerFor = (n) => "ABCD"[(n - 1) % 4];

function visualFor(domain, n) {
  if (domain === "SPA") return { type: "grid_transform", size: 3, marked: [1, 2], options: [[1, 2], [3, 6], [4, 7], [8, 9]] };
  if (domain === "ABS") return { type: "shape_transitions", pairs: [[[0, 1, 2], [1, 1, 2]], [[2, 0, 1], [0, 0, 1]]] };
  if (domain === "MEM") {
    return n % 2
      ? { type: "memory_grid", size: 3, presentation: "order", stimulus: [2, 6, 7], options: [[7, 6, 2], [6, 2, 7], [2, 6, 7], [2, 6, 1]], tile_ms: 550, gap_ms: 150, exposure_ms: null, mask_ms: 450 }
      : { type: "memory_grid", size: 3, presentation: "set", stimulus: [1, 5, 9], options: [[1, 5, 9], [1, 5, 8], [2, 5, 9], [3, 5, 7]], tile_ms: null, gap_ms: null, exposure_ms: 2300, mask_ms: 450 };
  }
  return null;
}

/** All items: `perDomain` per domain, ids SYN-<domain>-<nn>. */
export function fixtureItems(perDomain = 4) {
  const items = [];
  let n = 0;
  for (const domain of DOMAINS) {
    for (let i = 1; i <= perDomain; i++) {
      n++;
      items.push({ id: `SYN-${domain}-${String(i).padStart(2, "0")}`, n, domain, visual: visualFor(domain, i) });
    }
  }
  return items;
}

/**
 * Writes the fixture to a new temp directory and returns its path.
 * `mutate(files)` may change the documents before they are written.
 */
export function writeFixture({ perDomain = 4, mutate } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iqsona-assessment-"));
  const items = fixtureItems(perDomain);
  const files = {
    solutions: {
      version: "test",
      classification: "SYNTHETIC",
      items: items.map((it) => ({ id: it.id, revision: 1, answer_id: answerFor(it.n), solutions: { en: "synthetic" } })),
    },
    visuals: {
      version: "test",
      items: items.filter((it) => it.visual).map((it) => ({ id: it.id, revision: 1, visual: it.visual })),
    },
    locales: Object.fromEntries(
      FIXTURE_LOCALES.map((locale) => [
        locale,
        {
          locale,
          direction: locale === "he" ? "rtl" : "ltr",
          version: "test",
          items: items.map((it) => ({
            id: it.id,
            revision: 1,
            domain: it.domain,
            difficulty: "easy",
            visual_ref: it.visual ? it.id : null,
            prompt: `[${locale}] Synthetic ${it.domain} question ${it.n}`,
            choices: ["A", "B", "C", "D"].map((id) => ({ id, text: `[${locale}] option ${id}${it.n}` })),
          })),
        },
      ]),
    ),
  };
  mutate?.(files);
  fs.mkdirSync(path.join(dir, "assessment"));
  fs.mkdirSync(path.join(dir, "PRIVATE_INTERNAL"));
  fs.writeFileSync(path.join(dir, "PRIVATE_INTERNAL", "assessment-solutions.json"), JSON.stringify(files.solutions));
  fs.writeFileSync(path.join(dir, "assessment", "visuals.shared.json"), JSON.stringify(files.visuals));
  for (const [locale, doc] of Object.entries(files.locales)) {
    if (doc) fs.writeFileSync(path.join(dir, "assessment", `${locale}.json`), JSON.stringify(doc));
  }
  return dir;
}
