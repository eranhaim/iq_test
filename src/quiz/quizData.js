/**
 * RETIRED: the legacy 40-question quiz. The site no longer imports this file;
 * it is kept so server/test/scoring.test.js can check the legacy answer key,
 * which still scores historical attempts behind LEGACY_QUIZ=1.
 */
/**
 * Quiz content, in display order. English lives here; translations live in
 * lang/*.json as quiz.<id>.text and quiz.<id>.o<optionIndex>.
 *
 * The correct answers are NOT in this file: it ships to every browser. They
 * live in server/src/quiz/answerKey.js and the server scores each attempt.
 * When you add, remove or reorder questions or options, update that file too
 * (the server tests check that both list the same questions).
 *
 * Picture questions load their art by convention:
 *   /assets/quiz/<id>/question.svg
 *   /assets/quiz/<id>/option-1.svg ... option-6.svg
 * A placeholder shows until those files exist. Set the answer in the server key
 * once art is added.
 * `optionFiles` lists the option numbers to show when a question has fewer than
 * six; the server key then counts positions in that list.
 */

const LIKERT_OPTIONS = [
  "Strongly Agree",
  "Agree",
  "Neutral",
  "Disagree",
  "Strongly Disagree",
];

const choice = (id, text, options, extra = {}) => ({
  type: "question",
  id,
  text,
  options,
  ...extra,
});
const likert = (id, text) => choice(id, text, LIKERT_OPTIONS, { likert: true });
const picture = (id, extra = {}) => ({
  type: "question",
  id,
  picture: true,
  ...extra,
});
const numberGrid = (id, grid, options) => ({
  type: "question",
  id,
  grid,
  options,
});
const digits = (digitList) => ({ type: "digits", digits: digitList });
const milestone = (id, title, subtitle, description) => ({
  type: "milestone",
  id,
  title,
  subtitle,
  description,
});

export const quizFlow = [
  {
    type: "memorize",
    id: "word1",
    title: "Memorize this word",
    note: "You will be asked about it during the quiz",
    word: "Cognitive",
  },
  choice(
    "q1",
    "A farmer has 15 sheep. All but 8 die. How many are left?",
    ["7", "8", "15", "0", "3"],
  ),
  choice(
    "q2",
    "You pass the person in 3rd place. What place are you?",
    ["1", "4", "3", "2", "5"],
  ),
  choice(
    "q3",
    "How many corners does a cube have?",
    ["6", "4", "8", "5", "7"],
  ),
  likert("q4", "I prefer learning through hands-on experience"),
  choice(
    "q5",
    "What number comes next in this pattern?",
    ["20", "24", "30", "32", "36"],
    { sequence: "2, 4, 8, 16, ___" },
  ),
  choice("q6", "What number is missing?", ["13", "14", "15", "16", "17"], {
    sequence: "3, 6, 9, 12, ___, 18",
  }),
  digits([7, 3, 8, 5]),
  choice("q7", "What was the 2nd digit?", ["7", "3", "8", "1", "5"]),
  digits([4, 9, 2, 6, 1]),
  choice("q8", "What was the 3rd digit?", ["9", "2", "6", "3", "4"]),
  digits([3, 8, 5, 1, 7, 4]),
  choice("q9", "What was the 4th digit?", ["5", "1", "7", "8", "4"]),
  likert("q10", "I easily visualize 3D objects in my mind"),
  picture("q11"),
  milestone(
    "m1",
    "You're keeping a great pace",
    "",
    "Staying focused under time pressure helps you notice details and decide quickly.",
  ),
  picture("q12"),
  picture("q13"),
  picture("q14"),
  picture("q15"),
  picture("q16"),
  picture("q17"),
  picture("q18"),
  picture("q19"),
  picture("q20"),
  picture("q21"),
  picture("q22"),
  milestone(
    "m2",
    "You're past the halfway point",
    "",
    "You've answered {percent}% of the questions. Keep going!",
  ),
  picture("q23"),
  choice(
    "q24",
    "Which word did we ask you to remember at the start?",
    ["Smart", "IQ", "Brain", "Cognitive", "Intelligence"],
  ),
  picture("q25"),
  picture("q26"),
  picture("q27"),
  picture("q28"),
  {
    type: "memorize",
    id: "number1",
    title: "Memorize this number",
    note: "You will be asked about it after the quiz",
    digits: [4, 7, 2, 6],
  },
  picture("q29"),
  numberGrid(
    "q30",
    [2, 4, 6, 4, 6, 8, 6, 8],
    ["8", "12", "9", "14", "10", "16"],
  ),
  picture("q31"),
  milestone(
    "m3",
    "Almost there",
    "",
    "A few more questions and the test is complete.",
  ),
  picture("q32"),
  picture("q33"),
  numberGrid(
    "q34",
    [3, 7, 4, 2, 8, 6, 5, 9],
    ["3", "6", "4", "14", "5", "16"],
  ),
  picture("q35"),
  milestone(
    "m4",
    "You Are Almost There!",
    "Only {left} Questions Left!",
    "You've answered {percent}% of the questions. Just {left} more until your IQ score is ready!",
  ),
  picture("q36"),
  likert("q37", "Effort over time can make a person smarter"),
  likert("q38", "I tend to compare my results with other people's"),
  {
    type: "memorize",
    id: "word2",
    title: "Memorize one more word",
    note: "You will be asked about it after the quiz",
    word: "Elephant",
  },
  choice(
    "q39",
    "What is your age?",
    ["18-25", "26-29", "30-44", "45-60", "61 or older"],
  ),
  choice(
    "q40",
    "What is your education level?",
    [
      "Some high school",
      "High school diploma",
      "College/trade school",
      "Bachelor's degree",
      "Graduate degree",
    ],
  ),
];
