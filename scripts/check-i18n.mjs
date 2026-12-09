#!/usr/bin/env node
/**
 * Checks the site's translations against the English texts in the code.
 *
 * English lives in the code as the fallback of each t("key", "English")
 * call; src/lang/{he,es,ru,it}.json hold the other languages. This script:
 *   - extracts every key with its English text (literal calls, [key, text]
 *     pairs, FAQ entries, and the dynamic domain keys from domains.js);
 *   - fails if a language is missing a key, or a translation's {placeholders}
 *     differ from the English ones;
 *   - lists keys present in a language file but no longer used (warning, or
 *     a failure with --strict).
 *
 * Keys built from ids at runtime (game.${id}.name, ...) take their English
 * from src/premium/content.js and the lists below.
 *
 *   node scripts/check-i18n.mjs [--strict]
 *   node scripts/check-i18n.mjs --missing=he   prints that language's missing keys as JSON
 *   node scripts/check-i18n.mjs --prune        removes keys the code no longer uses
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LANGS = ["he", "es", "ru", "it"];
const DYNAMIC = [];
const args = process.argv.slice(2);
const strict = args.includes("--strict");
const dumpMissing = args.find((a) => a.startsWith("--missing="))?.split("=")[1];
const prune = args.includes("--prune");

const files = [];
const walk = (d) =>
  readdirSync(d).forEach((f) => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|mjs)$/.test(f)) files.push(p);
  });
walk("src");

const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const unescape = (s) => JSON.parse(`"${s}"`);
const english = new Map();
const conflicts = [];
const put = (key, text, where) => {
  const value = unescape(text);
  if (english.has(key) && english.get(key).text !== value) conflicts.push({ key, where, other: english.get(key).where });
  else english.set(key, { text: value, where });
};

for (const file of files) {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(new RegExp(String.raw`\bt\(\s*"([\w.-]+)"\s*,\s*${STR}`, "g"))) put(m[1], m[2], file);
  for (const m of src.matchAll(new RegExp(String.raw`\[\s*"([a-z][\w.-]*\.[\w.-]+)"\s*,\s*${STR}\s*\]`, "g"))) put(m[1], m[2], file);
  for (const m of src.matchAll(new RegExp(String.raw`qKey:\s*"([\w.-]+)",\s*aKey:\s*"([\w.-]+)",\s*q:\s*${STR},\s*a:\s*${STR}`, "g"))) {
    put(m[1], m[3], file);
    put(m[2], m[4], file);
  }
}
// Area names and descriptions are looked up by id.
const domains = readFileSync("src/assessment/domains.js", "utf8");
for (const m of domains.matchAll(new RegExp(String.raw`id:\s*"([A-Z]{3})",\s*name:\s*${STR},\s*about:\s*${STR}`, "g"))) {
  put(`assessment.domain.${m[1]}.name`, m[2], "src/assessment/domains.js");
  put(`assessment.domain.${m[1]}.about`, m[3], "src/assessment/domains.js");
}

// Premium keys built from ids at runtime: English comes from src/premium/content.js.
const premium = await import(new URL("../src/premium/content.js", import.meta.url));
for (const [id, text] of Object.entries(premium.GAME_TEXT)) {
  for (const field of ["name", "description", "instruction", "example", "strategy"]) {
    if (typeof text[field] === "string") put(`game.${id}.${field}`, JSON.stringify(text[field]).slice(1, -1), "src/premium/content.js");
  }
}
for (const c of premium.CATEGORIES) put(`category.${c.id}`, JSON.stringify(c.en).slice(1, -1), "src/premium/content.js");
for (const [n, w] of Object.entries(premium.WORKOUT_TEXT)) {
  put(`workout.day${n}.focus`, JSON.stringify(w.focus).slice(1, -1), "src/premium/content.js");
  put(`workout.day${n}.prompt`, JSON.stringify(w.prompt).slice(1, -1), "src/premium/content.js");
}
const outcomes = { hit: "Hit", hold: "Hold", miss: "Miss", falseAlarm: "Pressed on a distractor", early: "Early" };
for (const [k, v] of Object.entries(outcomes)) put(`result.outcome.${k}`, v, "src/premium/RoundResult.jsx");
for (const f of ["hollow", "striped"]) {
  for (const shape of ["circle", "triangle"]) {
    put(`game.dockScan.symbol.${f}${shape === "circle" ? "Circle" : "Triangle"}`, `${f} ${shape}`, "src/premium/games/DockScan.jsx");
  }
}

const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const dicts = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(`src/lang/${l}.json`, "utf8"))]));

let failures = 0;
const report = {};
for (const lang of LANGS) {
  const dict = dicts[lang];
  const missing = [];
  const badPlaceholders = [];
  const empty = [];
  for (const [key, { text }] of english) {
    if (!(key in dict)) missing.push(key);
    else if (!String(dict[key]).trim()) empty.push(key);
    else if (placeholders(dict[key]) !== placeholders(text)) badPlaceholders.push(key);
  }
  const unused = Object.keys(dict).filter((k) => !english.has(k) && !DYNAMIC.some((r) => r.test(k)));
  report[lang] = { missing, badPlaceholders, empty, unused };
  failures += missing.length + badPlaceholders.length + empty.length + (strict ? unused.length : 0);
}

// Dynamic keys: same set in every language.
const dynamicKeys = (l) => Object.keys(dicts[l]).filter((k) => DYNAMIC.some((r) => r.test(k)));
const allDynamic = new Set(LANGS.flatMap(dynamicKeys));
for (const lang of LANGS) {
  const have = new Set(dynamicKeys(lang));
  report[lang].missingDynamic = [...allDynamic].filter((k) => !have.has(k));
  failures += report[lang].missingDynamic.length;
}

if (prune) {
  for (const lang of LANGS) {
    const kept = Object.fromEntries(Object.entries(dicts[lang]).filter(([k]) => english.has(k)));
    writeFileSync(`src/lang/${lang}.json`, JSON.stringify(kept, null, 2) + "\n");
    console.log(`${lang}: removed ${report[lang].unused.length} unused key(s)`);
  }
  process.exit(0);
}

if (dumpMissing) {
  const out = Object.fromEntries(report[dumpMissing].missing.map((k) => [k, english.get(k).text]));
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

console.log(`${english.size} keys in the code, ${allDynamic.size} dynamic keys.`);
for (const c of conflicts) console.log(`  conflict: "${c.key}" has different English in ${c.where} and ${c.other}`);
for (const lang of LANGS) {
  const r = report[lang];
  const parts = [`missing ${r.missing.length}`, `placeholders ${r.badPlaceholders.length}`, `empty ${r.empty.length}`, `dynamic gaps ${r.missingDynamic.length}`, `unused ${r.unused.length}`];
  console.log(`${lang}: ${parts.join(", ")}`);
  for (const k of [...r.missing, ...r.missingDynamic].slice(0, 15)) console.log(`    missing: ${k}`);
  for (const k of r.badPlaceholders) console.log(`    placeholders differ: ${k}`);
  for (const k of r.empty) console.log(`    empty: ${k}`);
  if (strict) for (const k of r.unused.slice(0, 15)) console.log(`    unused: ${k}`);
}
failures += conflicts.length;
if (failures) {
  console.error(`FAIL: ${failures} translation problem(s).`);
  process.exit(1);
}
console.log("OK: every language has every key, with matching placeholders.");
