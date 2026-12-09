#!/usr/bin/env node
/**
 * Fails if confidential assessment content reached the built site.
 *
 * Reads the private bank from ASSESSMENT_CONTENT_DIR (never from the repo)
 * and searches every file under dist/ for item ids, prompts, choice texts
 * and solution texts. Prints only counts and file names, never content.
 *
 *   ASSESSMENT_CONTENT_DIR=... node scripts/check-bundle.mjs [distDir]
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Item ids and long texts (prompts, choices, solutions) from the private folder. */
export function loadConfidential(dir) {
  const needles = new Set();
  // Ignores short strings and ALL_CAPS metadata labels (folder names, classifications).
  const add = (s) => typeof s === "string" && s.trim().length >= 12 && !/^[A-Z0-9_]+$/.test(s.trim()) && needles.add(s.trim());
  const ids = new Set();
  for (const lang of ["he", "en", "es", "ru", "it"]) {
    const file = join(dir, "assessment", `${lang}.json`);
    if (!existsSync(file)) continue;
    const bank = JSON.parse(readFileSync(file, "utf8"));
    for (const item of bank.items || []) {
      if (typeof item.id === "string" && item.id) ids.add(item.id);
      add(item.prompt);
      for (const c of item.choices || []) add(c.text);
    }
  }
  const solutions = join(dir, "PRIVATE_INTERNAL", "assessment-solutions.json");
  if (existsSync(solutions)) {
    const walk = (v) => (typeof v === "string" ? add(v) : v && typeof v === "object" && Object.values(v).forEach(walk));
    walk(JSON.parse(readFileSync(solutions, "utf8")));
  }
  return { ids, needles };
}

// No hyphen in this set: outside a class it is literal, and "\-" is invalid with the u flag.
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * One regex for all ids. Ids contain hyphens (IQS-LOG-01), so a plain \b is
 * not enough: an id must not touch a letter or digit on either side, which
 * also keeps IQS-LOG-01 from matching inside IQS-LOG-010.
 */
export function idMatcher(ids) {
  if (!ids.size) return null;
  const alternatives = [...ids].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "gu");
}

/** Number of confidential matches (ids and texts) in one text. */
export function countMatches(text, { ids, needles }, matcher = idMatcher(ids)) {
  let n = matcher ? (text.match(matcher) || []).length : 0;
  for (const s of needles) if (text.includes(s)) n++;
  return n;
}

function main() {
  const dir = process.env.ASSESSMENT_CONTENT_DIR;
  const dist = process.argv[2] || "dist";
  if (!dir || !existsSync(dir)) {
    console.error("ASSESSMENT_CONTENT_DIR is not set or missing; cannot check the bundle.");
    process.exit(2);
  }
  if (!existsSync(dist)) {
    console.error(`${dist}/ not found; run the build first.`);
    process.exit(2);
  }

  const content = loadConfidential(dir);
  if (!content.ids.size) {
    console.error("No items found in the private content; cannot check the bundle.");
    process.exit(2);
  }
  const matcher = idMatcher(content.ids);

  const files = [];
  const list = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? list(join(d, f)) : files.push(join(d, f))));
  list(dist);

  let hits = 0;
  for (const f of files) {
    const n = countMatches(readFileSync(f, "utf8"), content, matcher);
    if (n) {
      hits += n;
      console.error(`  ${f}: ${n} confidential match(es)`);
    }
  }
  console.log(`Checked ${files.length} files against ${content.ids.size} item ids and ${content.needles.size} texts.`);
  if (hits) {
    console.error(`FAIL: ${hits} confidential match(es) in ${dist}/.`);
    process.exit(1);
  }
  console.log("OK: no confidential assessment content in the bundle.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
