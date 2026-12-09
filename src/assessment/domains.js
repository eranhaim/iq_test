/**
 * The six assessment areas, English fallbacks for their texts (i18n keys
 * `assessment.domain.{ID}.*`) and the training games whose tasks resemble
 * them. The link is "a related exercise", never a promise of improvement.
 */
export const DOMAINS = [
  {
    id: "LOG",
    name: "Logical reasoning",
    about: "Ordering items and applying conditions: which arrangements satisfy every clue.",
    games: ["launchOrder", "ruleMachine"],
  },
  {
    id: "NUM",
    name: "Numerical reasoning",
    about: "Working with quantities, steps and proportions described in short problems.",
    games: ["sumTrail"],
  },
  {
    id: "ABS",
    name: "Abstract reasoning",
    about: "Finding the rule that turns one group of shapes into another.",
    games: ["ruleMachine"],
  },
  {
    id: "SPA",
    name: "Spatial reasoning",
    about: "Following how a board looks after it is rotated, mirrored or flipped.",
    games: ["shiftedWindow", "dockScan"],
  },
  {
    id: "MEM",
    name: "Visual memory",
    about: "Remembering which tiles were shown, or in which order, after a short exposure.",
    games: ["lightTrail", "shiftedWindow"],
  },
  {
    id: "VER",
    name: "Verbal reasoning",
    about: "Reading short statements and instructions precisely, including order and exceptions.",
    games: ["launchOrder"],
  },
];

export const DOMAIN_BY_ID = Object.fromEntries(DOMAINS.map((d) => [d.id, d]));

/**
 * Unscored familiarization items. Written for this page, not taken from the
 * assessment: they only show how each format works.
 */
export const PRACTICE = {
  choice: {
    prompt: ["assessment.practice.choice.prompt", "Which number comes next? 2, 4, 6, 8, …"],
    choices: [
      { id: "a", text: "9" },
      { id: "b", text: "10" },
      { id: "c", text: "12" },
      { id: "d", text: "16" },
    ],
    answer: "b",
    explain: ["assessment.practice.choice.explain", "Each number is 2 more than the one before, so 10 comes next."],
  },
  order: {
    size: 3,
    stimulus: [1, 5, 9],
    prompt: ["assessment.practice.order.prompt", "In what order did the tiles light up?"],
    choices: [
      { id: "a", text: "9 → 5 → 1" },
      { id: "b", text: "1 → 9 → 5" },
      { id: "c", text: "1 → 5 → 9" },
      { id: "d", text: "5 → 1 → 9" },
    ],
    answer: "c",
  },
  set: {
    size: 3,
    stimulus: [3, 4, 8],
    prompt: ["assessment.practice.set.prompt", "Which tiles lit up on the practice board?"],
    choices: [
      { id: "a", text: "3, 4, 8", cells: [3, 4, 8] },
      { id: "b", text: "3, 5, 8", cells: [3, 5, 8] },
      { id: "c", text: "2, 4, 8", cells: [2, 4, 8] },
      { id: "d", text: "3, 4, 7", cells: [3, 4, 7] },
    ],
    answer: "a",
  },
};
