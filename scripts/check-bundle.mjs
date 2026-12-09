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
import { join } from "node:path";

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

const needles = new Set();
// Ignores short strings and ALL_CAPS metadata labels (folder names, classifications).
const add = (s) => typeof s === "string" && s.trim().length >= 12 && !/^[A-Z0-9_]+$/.test(s.trim()) && needles.add(s.trim());
const ids = new Set();
for (const lang of ["he", "en", "es", "ru", "it"]) {
  const file = join(dir, "assessment", `${lang}.json`);
  if (!existsSync(file)) continue;
  const bank = JSON.parse(readFileSync(file, "utf8"));
  for (const item of bank.items || []) {
    ids.add(item.id);
    add(item.prompt);
    for (const c of item.choices || []) add(c.text);
  }
}
const solutions = join(dir, "PRIVATE_INTERNAL", "assessment-solutions.json");
if (existsSync(solutions)) {
  const walk = (v) => (typeof v === "string" ? add(v) : v && typeof v === "object" && Object.values(v).forEach(walk));
  walk(JSON.parse(readFileSync(solutions, "utf8")));
}
if (!ids.size) {
  console.error("No items found in the private content; cannot check the bundle.");
  process.exit(2);
}

const files = [];
const list = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? list(join(d, f)) : files.push(join(d, f))));
list(dist);

let hits = 0;
for (const f of files) {
  const text = readFileSync(f, "utf8");
  let n = 0;
  for (const id of ids) if (new RegExp(`\b${id.replace(/[-]/g, "\-")}\b`).test(text)) n++;
  for (const s of needles) if (text.includes(s)) n++;
  if (n) {
    hits += n;
    console.error(`  ${f}: ${n} confidential match(es)`);
  }
}
console.log(`Checked ${files.length} files against ${ids.size} item ids and ${needles.size} texts.`);
if (hits) {
  console.error(`FAIL: ${hits} confidential match(es) in ${dist}/.`);
  process.exit(1);
}
console.log("OK: no confidential assessment content in the bundle.");
