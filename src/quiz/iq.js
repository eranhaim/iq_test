/**
 * Estimated IQ from the share of scored questions answered correctly:
 * 0% -> 85, 50% -> 118, 100% -> 150. Keep in sync with server/src/iq.js.
 */
export function estimateIq(correct, total) {
  if (!total) return 100;
  const share = Math.min(Math.max(correct / total, 0), 1);
  return Math.round(85 + 65 * share);
}

/** Famous people to compare against, lowest IQ first. Edit freely. */
export const FIGURES = [
  { id: "washington", name: "George Washington", iq: 113 },
  { id: "napoleon", name: "Napoleon Bonaparte", iq: 118 },
  { id: "lincoln", name: "Abraham Lincoln", iq: 123 },
  { id: "edison", name: "Thomas Edison", iq: 145 },
  { id: "einstein", name: "Albert Einstein", iq: 160 },
  { id: "newton", name: "Isaac Newton", iq: 190 },
];

/**
 * Three columns for the comparison chart: the figure just below the score,
 * "you", and the figure just above. At either end of the list, "you" moves
 * to the edge and the two nearest figures fill the other columns.
 */
export function comparisonColumns(iq) {
  const you = { id: "you" };
  const below = FIGURES.filter((f) => f.iq <= iq);
  const above = FIGURES.filter((f) => f.iq > iq);
  if (below.length && above.length) return [below.at(-1), you, above[0]];
  if (!below.length) return [you, above[0], above[1]];
  return [below.at(-2), below.at(-1), you];
}
