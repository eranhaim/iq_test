#!/usr/bin/env node
/**
 * Adds translations to src/lang/{lang}.json from one or more JSON files of
 * { key: text }. Existing keys are only replaced with --overwrite.
 *
 *   node scripts/merge-translations.mjs <lang> <file.json> [...] [--overwrite]
 */
import { readFileSync, writeFileSync } from "node:fs";

const [lang, ...rest] = process.argv.slice(2);
const overwrite = rest.includes("--overwrite");
const files = rest.filter((a) => !a.startsWith("--"));
if (!/^(he|es|ru|it)$/.test(lang || "") || !files.length) {
  console.error("usage: merge-translations.mjs <he|es|ru|it> <file.json> [...] [--overwrite]");
  process.exit(2);
}
const path = `src/lang/${lang}.json`;
const dict = JSON.parse(readFileSync(path, "utf8"));
let added = 0;
let skipped = 0;
for (const file of files) {
  for (const [key, text] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) {
    if (key in dict && !overwrite) skipped++;
    else {
      dict[key] = text;
      added++;
    }
  }
}
writeFileSync(path, JSON.stringify(dict, null, 2) + "\n");
console.log(`${lang}: ${added} added, ${skipped} already present`);
