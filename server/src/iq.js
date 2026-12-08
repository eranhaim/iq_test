/**
 * Estimated IQ from the share of scored questions answered correctly:
 * 0% -> 85, 50% -> 118, 100% -> 150. This is the only copy of the formula;
 * the site never computes a score.
 *
 * LIMITATIONS (see docs/scoring.md): this is a straight-line mapping chosen for
 * the product, not a normed or validated psychometric scale. It ignores age,
 * time taken, question difficulty and any reference population, and it has
 * not been checked against an established IQ test. Do not present the result
 * as a clinical or scientifically validated IQ.
 */
export function estimateIq(correct, total) {
  if (!total) return null;
  const share = Math.min(Math.max(correct / total, 0), 1);
  return Math.round(85 + 65 * share);
}
