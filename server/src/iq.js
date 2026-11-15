/**
 * Estimated IQ from the share of scored questions answered correctly:
 * 0% -> 85, 50% -> 118, 100% -> 150. Keep in sync with src/quiz/iq.js.
 */
export function estimateIq(correct, total) {
  if (!total) return null;
  const share = Math.min(Math.max(correct / total, 0), 1);
  return Math.round(85 + 65 * share);
}
