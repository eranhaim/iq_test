import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ANSWER_KEY } from "../src/quiz/answerKey.js";
import { scoreAnswers } from "../src/quiz/scoring.js";
import { estimateIq } from "../src/iq.js";
import { quizFlow } from "../../src/quiz/quizData.js";
import { sheet } from "./fixtures.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE_SRC = path.resolve(here, "../../src");
const ids = Object.keys(ANSWER_KEY);
const scored = ids.filter((id) => ANSWER_KEY[id].correct !== null);

test("formula is unchanged: 85 + 65 x share, rounded", () => {
  assert.equal(estimateIq(0, 33), 85);
  assert.equal(estimateIq(33, 33), 150);
  assert.equal(estimateIq(16, 33), Math.round(85 + (65 * 16) / 33));
  assert.equal(estimateIq(0, 0), null);
});

test("scores a full sheet against the server key", () => {
  assert.equal(scored.length, 33);
  const all = scoreAnswers(sheet());
  assert.deepEqual([all.ok, all.correct, all.total, all.iq], [true, 33, 33, 150]);
  const none = scoreAnswers(sheet({ right: false }));
  assert.deepEqual([none.ok, none.correct, none.total, none.iq], [true, 0, 33, 85]);
});

test("unscored questions do not change the score", () => {
  const base = sheet();
  const changed = { ...base, q4: 4, q39: 3, q40: 2, q36: 5 };
  assert.equal(scoreAnswers(changed).iq, scoreAnswers(base).iq);
});

test("rejects malformed answer sheets", () => {
  const good = sheet();
  const bad = [
    null,
    "q1=1",
    [1, 2, 3],
    { ...good, q1: 5 }, // option out of range (q1 has 5 options: 0..4)
    { ...good, q11: 6 },
    { ...good, q1: -1 },
    { ...good, q1: 1.5 },
    { ...good, q1: "1" },
    { ...good, q99: 0 }, // unknown question
    { ...good, ...JSON.parse('{"__proto__": 1}') },
    { ...good, constructor: 0 },
  ];
  for (const answers of bad) {
    const result = scoreAnswers(answers);
    assert.equal(result.ok, false, `accepted ${JSON.stringify(answers)}`);
  }
  const { q40, ...partial } = good;
  assert.deepEqual(scoreAnswers(partial), { ok: false, error: "incomplete_attempt" });
});

test("server key matches the questions the site shows", () => {
  const questions = quizFlow.filter((s) => s.type === "question");
  assert.deepEqual(
    questions.map((q) => q.id),
    ids,
    "same questions in the same order",
  );
  for (const q of questions) {
    const shown = q.options ? q.options.length : (q.optionFiles || [1, 2, 3, 4, 5, 6]).length;
    assert.equal(ANSWER_KEY[q.id].options, shown, `${q.id} option count`);
  }
});

test("the site's quiz data carries no answer key", () => {
  for (const step of quizFlow) {
    assert.ok(!("correct" in step), `${step.id} still has 'correct'`);
  }
});

test("no site file imports server code or the answer key", () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(jsx?|tsx?)$/.test(entry.name)) files.push(full);
    }
  };
  walk(SITE_SRC);
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const imports = /(?:from\s*|import\s*\(\s*)["'][^"']*(?:answerKey|scoring|server\/)[^"']*["']/;
    assert.ok(!imports.test(text), `${path.relative(SITE_SRC, file)} imports server code`);
  }
});
