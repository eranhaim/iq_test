/**
 * The seven daily workouts (docs/specs/premium-games-original.txt): three
 * games each, played at the user's own level. Day n of a user's program is
 * their (number of earlier workouts mod 7) + 1. `alternatives` are the
 * suggested swaps for a position (the timed reaction game can be replaced by
 * Dock Scan; day 7 lets the user pick Dock Scan or Sum Trail).
 */
export const WORKOUT_DAYS = [
  { day: 1, games: ["lightTrail", "launchOrder", "dockScan"], alternatives: {} },
  { day: 2, games: ["shiftedWindow", "sumTrail", "ruleMachine"], alternatives: {} },
  { day: 3, games: ["lightTrail", "ruleMachine", "signalHold"], alternatives: { 3: ["dockScan"] } },
  { day: 4, games: ["shiftedWindow", "launchOrder", "sumTrail"], alternatives: {} },
  { day: 5, games: ["dockScan", "sumTrail", "lightTrail"], alternatives: {} },
  { day: 6, games: ["ruleMachine", "shiftedWindow", "signalHold"], alternatives: { 3: ["dockScan"] } },
  { day: 7, games: ["launchOrder", "lightTrail", "dockScan"], alternatives: { 3: ["sumTrail"] } },
];

export const TIME_ZONE = "Asia/Jerusalem";

/** YYYY-MM-DD of `date` in Israel. */
export const localDate = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
