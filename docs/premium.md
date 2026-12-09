# Premium training (Sprint 3)

Premium members get seven short training games, a daily three-game workout,
per-game progress and five strategy articles, at `/train` (`/he/train`, …).
The game specs are in `docs/specs/`: `premium-games-original.txt` and
`premium-games-validated.txt`. Where they differ, the validated spec wins.

**What the games are not:** a score in a game describes performance in that
game, at that level, under those conditions. Nothing in the product claims
that training raises IQ or general cognitive ability, and there is no
combined score across games and no ranking against other people. The Learn
page cites a controlled trial that found no transfer (Kable et al., 2017).

## The games

| id | Name | Category | Timed | Response |
|---|---|---|---|---|
| `lightTrail` | Light Trail Recall | memory | yes | `{ selections: [cell…] }` |
| `shiftedWindow` | Shifted Window | attention | yes | `{ marks: [cell…] }` (at most K) |
| `launchOrder` | Launch Order | logic | no | `{ order: ["A"…] }` |
| `ruleMachine` | Rule Machine | logic | no | one `{ choice }` per item, 4 items per round |
| `sumTrail` | Sum Trail | numbers | no | `{ path: [cell…] }` |
| `dockScan` | Dock Scan | attention | no | `{ marks: [cell…] }` |
| `signalHold` | Signal or Hold | speed | yes | `{ trials: [{ presses: [ms…] }] }` |

Each game has five levels, an unscored tutorial ("See example") built from a
reference item, scored rounds and unscored practice replays of a finished
round.

## Architecture

**All game logic is on the server** (`server/src/games/`). The Docker build
context is `server/` only, and the answer must never reach the browser. The
client renders the public part of an item and sends the raw response. The
server scores it, stores it and returns feedback.

| File | What it does |
|---|---|
| `rng.js` | Seeded PRNG (mulberry32), `pick`/`shuffle`/`sample`, `median`. |
| `common.js` | Response validation (`BadResponse`, `cellList`), level recommendation. |
| `lightTrail.js` … `signalHold.js` | One module per game, same interface (below). |
| `index.js` | Registry, `buildRound`, `tutorialItem`, curated fallback pool. |
| `workouts.js` | The seven workout days and their swap alternatives. |
| `server/src/routes/premium.js` | HTTP API, mounted at `/api/premium`. |
| `server/migrations/005_premium.sql` | `game_levels`, `workouts`, `workout_items`, `game_rounds`. |

Game module interface:

```js
{
  id, category, timed, itemsPerRound, scoringVersion, contentVersion,
  levels,                     // per-level parameters from the spec
  reference,                  // the spec's reference items (10 per game, 70 in all)
  generate(level, rng, ctx),  // a new item; ctx.recent avoids repeats
  validate(item) -> errors[], // the generator's output is always validated
  publicItem(item),           // what the browser may see
  score(item, response) -> { points, max, raw, extraOk, details },
}
```

`buildRound` seeds the generator from `game:level:contentVersion:seed`. It
tries up to 100 generated items, keeps the first that passes `validate`, and
otherwise falls back to the curated pool (the reference items of that level).
The seed and both versions are stored with the round, so a round can be
rebuilt and re-scored.

### API (`/api/premium`, signed-in users only)

| Route | Premium needed | Notes |
|---|---|---|
| `GET /games` | no | Level and round count per game. |
| `GET /progress/:game` | no | Scored rounds for the chart and table. |
| `GET /rounds/:id` | no | One of your own rounds (public item, result). |
| `POST /games/:game/level` | yes | Accept an up/down offer or pick a level. |
| `POST /rounds` | yes | Create a round: `kind` scored / tutorial / practice. Idempotent per `clientRoundId`. |
| `POST /rounds/:id/submit` | yes | Score a response. A second submit returns the stored result; nothing is counted twice. |
| `POST /rounds/:id/answer` | yes | Rule Machine: answer one item. The first answer counts. |
| `POST /rounds/:id/void` | yes | A timed round that was interrupted. |
| `GET /workout/today` | yes | Creates today's workout if needed. |
| `POST /workout/today/swap` | yes | Swap one game before the workout starts (409 after). |
| `POST /workout/today/finish` | yes | Mark the workout finished. |

Without premium, the play routes answer `402 premium_required`. Every query
is scoped to the signed-in user: another user's round is a 404.

### Decisions

- **After premium ends**, progress, history and Learn stay readable; starting
  a round needs premium. The purchased IQ result stays visible as before.
  (The spec leaves this to the project; it is easy to change in
  `premium.js`.)
- **Adaptive difficulty is an offer, not automatic.** Two scored rounds in a
  row at ≥ 80% offer the next level. Where the spec has an extra condition
  (for example no false marks), both must hold. Two rounds in a row below
  60% offer the previous level. The player accepts or ignores the offer.
- **Workout day** = number of earlier workouts mod 7, plus 1. The local date
  is Asia/Jerusalem. Before a workout starts, any of its three games can be
  swapped for a game not already in it. The spec's suggested swaps (Dock Scan
  for Signal or Hold on days 3 and 6, Sum Trail for Dock Scan on day 7) are
  in `workouts.js`.
- **Timed rounds cannot be resumed.** Hiding the page, rotating the device,
  leaving the screen or reloading during a timed round voids it, and a new
  round is offered. Untimed puzzles keep a draft in `localStorage` and come
  back after a reload or a language switch.
- **Signal or Hold** keeps progress per input method (keyboard, touch,
  mouse, pen), because reaction times aren't comparable across them.
- **Mode** is always `standard`. The spec's other modes are not built.

## Frontend

`src/premium/` is lazy-loaded at `train/*` (`src/App.jsx`).

| File | What it does |
|---|---|
| `PremiumApp.jsx` | Routes, side navigation (desktop) or bottom navigation (mobile). |
| `Today.jsx` | Today's workout, swaps, the summary after finishing. |
| `Library.jsx` | Games list with category filters, and the game detail page. |
| `GameScreen.jsx` | One round: intro → play → saving → result, plus recovery. |
| `games/*.jsx` | One component per game. |
| `RoundResult.jsx` | Per-game feedback, mini boards, tip, level offer, related article. |
| `Progress.jsx` | SVG chart plus a table with the same data. Trend from 3 comparable rounds. |
| `Learn.jsx` | The five articles and the measurement note. |
| `content.js` | English game texts, categories, workout texts, articles (he/en). |
| `premium.css` | All premium styles (`--tr-*` variables). Breakpoints 600 and 1024 px. |

## Languages

- **English and Hebrew are complete**, including the five articles. Hebrew
  is RTL; game boards keep their spatial layout (`dir="ltr"`), and the Launch
  Order slots and result line follow the page direction.
- **Spanish, Russian and Italian:** the premium area (about 260 keys) is
  **not translated** and shows English. The articles also fall back to
  English, with `lang="en"` set on them. The Home page, FAQ and category
  names are translated. Game names stay in English in these three languages.
  To translate, collect the `t("key", "English")` calls in `src/premium/`,
  plus the dynamic keys `game.{id}.*`, `category.*` and `workout.day{n}.*`
  (English in `content.js`). Then add them to `src/lang/*.json`.
  `src/lang/he.json` has the full set of keys to copy.

## Tests

- `server/test/games.test.js`: every reference item scores as the spec
  says, plus randomized property tests. Generated items are always valid,
  solvable and unique where required, scores stay in range, seeds are
  deterministic, and recommendations stay bounded.
- `server/test/premium.test.js`: entitlement (402), all 70 reference items
  through the HTTP API, idempotent create and submit, voiding,
  cross-account isolation, level offers, the workout flow.

Run: `cd server && npm test`.

## Limitations and open items

- **Client timing is trusted.** Reaction times (Signal or Hold) and
  presentation timing are measured in the browser. A modified client can
  fake them; it only affects that player's own training data.
- **Display latency.** The response window opens when the symbol is put
  in the page. It is painted with the next frame, so up to one frame
  (~16 ms at 60 Hz) is counted in the reaction time.
- **Level parameters are the spec's proposals.** They need calibration
  from pilot data: first-attempt success, drop-out and whether the
  instructions are understood at each level.
- **Puzzle pool size.** Items are generated on demand (validated), so
  there is no fixed pool. Repeats are avoided only against the player's
  recent items. The spec asks for a pool-size decision before launch.
- **Re-subscribing** after cancellation is only possible through the quiz
  checkout. There is no "renew" button in the account or the paywall.
- **Brand:** the palette and fonts are the spec's proposal, not confirmed
  brand assets.
- **Accessibility** was checked with keyboard and narrow screens (320 px).
  It was not checked with a real screen reader or at 200% text size.
