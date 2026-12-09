import { ANSWER_KEY } from "./answerKey.js";
import { estimateIq } from "../iq.js";

const QUESTION_IDS = Object.keys(ANSWER_KEY);

/**
 * Checks a submitted answer sheet and scores it against the server's key.
 *
 * `answers` must be a plain object { questionId: optionIndex } that answers
 * every question exactly once with a valid option index; anything else is
 * rejected, so a client cannot submit extra keys, partial sheets or a score of
 * its own. Returns { ok: true, answers, correct, total, iq } with a clean copy
 * of the answers, or { ok: false, error }.
 */
export function scoreAnswers(answers) {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return { ok: false, error: "invalid_answers" };
  }
  const keys = Object.keys(answers);
  if (keys.length > QUESTION_IDS.length) return { ok: false, error: "invalid_answers" };

  const clean = {};
  for (const key of keys) {
    const entry = Object.hasOwn(ANSWER_KEY, key) ? ANSWER_KEY[key] : null;
    const value = answers[key];
    if (!entry) return { ok: false, error: "invalid_answers" };
    if (!Number.isInteger(value) || value < 0 || value >= entry.options) {
      return { ok: false, error: "invalid_answers" };
    }
    clean[key] = value;
  }
  if (QUESTION_IDS.some((id) => !(id in clean))) {
    return { ok: false, error: "incomplete_attempt" };
  }

  let correct = 0;
  let total = 0;
  for (const id of QUESTION_IDS) {
    const { correct: right } = ANSWER_KEY[id];
    if (right === null) continue;
    total += 1;
    if (clean[id] === right) correct += 1;
  }
  return { ok: true, answers: clean, correct, total, iq: estimateIq(correct, total) };
}
