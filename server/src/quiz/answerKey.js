/**
 * The quiz answer key. Server only: it must never be imported by the site
 * (src/), so the correct answers are not shipped to browsers.
 *
 * One entry per question in src/quiz/quizData.js, in the same order:
 *   options: how many answer buttons the question shows (valid answers are
 *            0 .. options-1)
 *   correct: index of the correct option, or null when the question is not
 *            scored (Likert, age, education, and q36, which has no art yet)
 *
 * When you add, remove or reorder a question or its options, update this file
 * too. `npm test` (server) checks that both files list the same questions with
 * the same number of options.
 */
export const ANSWER_KEY = Object.freeze({
  q1: { options: 5, correct: 1 },
  q2: { options: 5, correct: 2 },
  q3: { options: 5, correct: 2 },
  q4: { options: 5, correct: null },
  q5: { options: 5, correct: 3 },
  q6: { options: 5, correct: 2 },
  q7: { options: 5, correct: 1 },
  q8: { options: 5, correct: 1 },
  q9: { options: 5, correct: 1 },
  q10: { options: 5, correct: null },
  q11: { options: 6, correct: 0 },
  q12: { options: 6, correct: 5 },
  q13: { options: 6, correct: 1 },
  q14: { options: 6, correct: 0 },
  q15: { options: 6, correct: 2 },
  q16: { options: 6, correct: 0 },
  q17: { options: 6, correct: 5 },
  q18: { options: 6, correct: 5 },
  q19: { options: 6, correct: 4 },
  q20: { options: 6, correct: 5 },
  q21: { options: 6, correct: 4 },
  q22: { options: 6, correct: 0 },
  q23: { options: 6, correct: 4 },
  q24: { options: 5, correct: 3 },
  q25: { options: 6, correct: 2 },
  q26: { options: 6, correct: 3 },
  q27: { options: 6, correct: 0 },
  q28: { options: 6, correct: 0 },
  q29: { options: 6, correct: 3 },
  q30: { options: 6, correct: 4 },
  q31: { options: 6, correct: 2 },
  q32: { options: 6, correct: 5 },
  q33: { options: 6, correct: 4 },
  q34: { options: 6, correct: 2 },
  q35: { options: 6, correct: 4 },
  q36: { options: 6, correct: null },
  q37: { options: 5, correct: null },
  q38: { options: 5, correct: null },
  q39: { options: 5, correct: null },
  q40: { options: 5, correct: null },
});
