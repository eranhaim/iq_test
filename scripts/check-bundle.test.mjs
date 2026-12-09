/**
 * Regression tests for scripts/check-bundle.mjs, on a synthetic private
 * folder (made-up items, never the real bank).  Run: npm run test:scripts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { countMatches, idMatcher, loadConfidential } from "./check-bundle.mjs";

const SCRIPT = fileURLToPath(new URL("./check-bundle.mjs", import.meta.url));

function syntheticPrivateDir() {
  const root = mkdtempSync(join(tmpdir(), "check-bundle-"));
  mkdirSync(join(root, "assessment"));
  const bank = {
    items: [
      { id: "SYN-LOG-01", prompt: "Synthetic prompt about a made-up sequence", choices: [{ text: "Synthetic choice number one" }] },
      { id: "SYN-LOG-02", prompt: "Another synthetic prompt for testing only", choices: [] },
    ],
  };
  writeFileSync(join(root, "assessment", "en.json"), JSON.stringify(bank));
  return root;
}

function runCli(privateDir, files) {
  const dist = mkdtempSync(join(tmpdir(), "check-bundle-dist-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dist, name), body);
  const r = spawnSync(process.execPath, [SCRIPT, dist], { env: { ...process.env, ASSESSMENT_CONTENT_DIR: privateDir }, encoding: "utf8" });
  rmSync(dist, { recursive: true, force: true });
  return r;
}

test("item ids are found on their own, with hyphens and at word edges", () => {
  const m = idMatcher(new Set(["SYN-LOG-01", "SYN-LOG-02"]));
  const count = (t) => (t.match(m) || []).length;
  assert.equal(count('const q={id:"SYN-LOG-01"}'), 1);
  assert.equal(count("SYN-LOG-01"), 1, "whole text");
  assert.equal(count("x SYN-LOG-02, SYN-LOG-01."), 2);
  assert.equal(count("/items/SYN-LOG-01/img.png"), 1);
});

test("an id is not matched inside a longer id or word", () => {
  const m = idMatcher(new Set(["SYN-LOG-01"]));
  const count = (t) => (t.match(m) || []).length;
  assert.equal(count("SYN-LOG-010"), 0);
  assert.equal(count("XSYN-LOG-01"), 0);
  assert.equal(count("SYN-LOG-0"), 0);
});

test("regex characters in ids are treated literally", () => {
  const m = idMatcher(new Set(["A.B+1"]));
  assert.equal(("A.B+1 AxB+1".match(m) || []).length, 1);
});

test("countMatches counts ids and texts from the private folder", () => {
  const dir = syntheticPrivateDir();
  try {
    const content = loadConfidential(dir);
    assert.deepEqual([...content.ids].sort(), ["SYN-LOG-01", "SYN-LOG-02"]);
    assert.equal(countMatches("nothing here", content), 0);
    assert.equal(countMatches('{"id":"SYN-LOG-02"}', content), 1);
    assert.equal(countMatches("Synthetic choice number one", content), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the command fails on a bundle that leaks only an item id", () => {
  const dir = syntheticPrivateDir();
  try {
    const leaked = runCli(dir, { "index.js": 'export const next = "SYN-LOG-01";' });
    assert.equal(leaked.status, 1, leaked.stdout + leaked.stderr);
    assert.match(leaked.stderr, /index\.js: 1 confidential match/);
    assert.doesNotMatch(leaked.stdout + leaked.stderr, /SYN-LOG-01/, "never prints the content");

    const clean = runCli(dir, { "index.js": 'export const next = "SYN-LOG-010";' });
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
    assert.match(clean.stdout, /OK: no confidential/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
