import { ANSWER_KEY } from "../src/quiz/answerKey.js";

export const QUESTION_IDS = Object.keys(ANSWER_KEY);

/** A complete answer sheet with every scored answer right (or wrong). */
export function sheet({ right = true } = {}) {
  return Object.fromEntries(
    QUESTION_IDS.map((id) => {
      const { options, correct } = ANSWER_KEY[id];
      if (correct === null) return [id, 0];
      return [id, right ? correct : (correct + 1) % options];
    }),
  );
}
