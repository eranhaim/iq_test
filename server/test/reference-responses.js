/**
 * For each of the 70 reference challenges: the answer to send and the score the
 * validated spec expects. Where the spec gives a specific check (M2A, V4A,
 * L2A, P4B, S2A, S3B, A1A, every Signal or Hold vector) that check is used;
 * otherwise the reference solution, which must score full marks.
 */
import { changedCells } from "../src/games/shiftedWindow.js";
import { targetCells } from "../src/games/dockScan.js";

export function referenceResponse(game, ref) {
  switch (game) {
    case "lightTrail":
      if (ref.id === "M2A") return { response: { selections: [1, 5, 4, 8] }, expect: { points: 2, max: 4 } };
      return { response: { selections: ref.item.sequence }, expect: { points: ref.item.sequence.length, max: ref.item.sequence.length } };
    case "shiftedWindow":
      if (ref.id === "V4A") return { response: { marks: [2, 5, 12] }, expect: { points: 1, max: 3 } };
      return { response: { marks: changedCells(ref.item) }, expect: { points: ref.item.k, max: ref.item.k } };
    case "launchOrder":
      if (ref.id === "L2A") return { response: { order: ["C", "A", "B", "D"] }, expect: { points: 2, max: 3 } };
      return { response: { order: ref.solution }, expect: { points: ref.item.clues.length, max: ref.item.clues.length } };
    case "ruleMachine":
      if (ref.id === "P4B") return { response: "b", expect: { points: 0, max: 1, counterexample: { input: 3, output: 9, got: 7 } } };
      return { response: ref.item.answer, expect: { points: 1, max: 1, counterexample: null } };
    case "sumTrail":
      if (ref.id === "S2A") return { response: { path: [1, 4, 5, 6] }, expect: { points: 0, max: 1 } };
      if (ref.id === "S3B") return { response: { path: [1, 2, 3, 7, 11] }, expect: { points: 1, max: 1 } };
      return { response: { path: ref.example }, expect: { points: 1, max: 1 } };
    case "dockScan":
      if (ref.id === "A1A") return { response: { marks: [1, 2] }, expect: { points: 0.25, max: 1 } };
      return { response: { marks: targetCells(ref.item) }, expect: { points: 1, max: 1 } };
    case "signalHold":
      return { response: { trials: ref.presses.map((p) => ({ presses: p })) }, expect: { points: ref.expected.points, max: 10 } };
    default:
      throw new Error(game);
  }
}
