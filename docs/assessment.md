# Reasoning assessment

The 60-question, six-area reasoning assessment that replaced the legacy
40-question IQ quiz for new attempts (branch `feature/iqsona-premium`).
It is described to users as a **reasoning assessment pending psychometric
validation**: no IQ, percentile, ranking, mental age or diagnosis.

> **Needs the owner's approval before launch.** The product was sold as an IQ
> test. Moving to a reasoning assessment with no IQ score changes what
> customers buy, the marketing and the legal texts. Eran must approve it.
> Historical IQ results are kept as they were and are never recalculated.

## Confidential content

Questions, answer keys, solutions and stimuli are **not in this repository**
and must never be committed, bundled into the site, logged or put in public
docs. The server reads them at start-up from a private folder:

```
ASSESSMENT_CONTENT_DIR=/path/to/private/extracted
  assessment/{he,en,es,ru,it}.json          items: id, revision, domain, prompt, choices A–D, visual_ref
  assessment/visuals.shared.json            board and shape stimuli
  PRIVATE_INTERNAL/assessment-solutions.json answer_id per item
```

- `server/src/assessment/content.js` validates everything (ids and order match
  the key in every language, revisions, four distinct non-empty choices,
  visual references, memory items have a memory visual, all six areas
  present). Any problem → `GET /api/assessment/status` answers
  `{ available: false }` and the site shows "not available right now".
  Production refuses to start without `ASSESSMENT_CONTENT_DIR`.
- The bank version is `reasoning-<solutions.version>` and the content hash is a
  SHA-256 over the files. Both are stored on each session and attempt.
- Tests use a **synthetic** fixture (`server/test/assessment-fixture.js`, ids
  `SYN-…`); a test fails if it ever contains a real id.
- `npm run check:bundle` (with `ASSESSMENT_CONTENT_DIR` set) fails if any item
  id, prompt, choice or solution text appears in `dist/`. Run it after every
  build, and on any folder: `node scripts/check-bundle.mjs <dir>`.

## Flow

1. `GET /status` → intro (or resume, or "continue in <language>").
2. Unscored practice question (written for the page, not from the bank).
3. `POST /sessions { lang, clientSessionId }` → the server fixes the item order
   (areas interleaved; withdrawn items skipped), shuffles each item's choices
   with a crypto RNG, and locks the language. Idempotent per
   `clientSessionId`; at most 10 new sessions per visitor per day.
4. Each step comes from the server and holds only the current item. Choices are
   sent by id; the first answer counts (same answer again → `duplicate`, a
   different one → 409).
5. Memory items: `ready` shows only the format and timing. `POST /exposure`
   releases the stimulus once; `POST /exposure/complete` checks the elapsed
   time (at least 80% of the exposure, at most exposure + 20 s). A second
   exposure, a hidden page, a rotation, a reload or out-of-range timing voids
   the item (`invalid`, excluded from the denominator). Unscored practice runs
   before the first item of each memory mode with the real timing.
6. The last answer creates a `quiz_attempts` row (`kind = 'reasoning'`,
   `iq = NULL`, `total` = valid items, `domain_scores`, `invalid_count`) and the
   existing email → checkout funnel takes over.

Content changing mid-session → 409 `content_changed`; the session is abandoned
and the user starts again. Historical attempts are never rescored.

## Scoring and report

- Correct of valid, overall and per area. An area is reported only when at
  least 60% of its items are valid; otherwise "not enough valid questions".
- `GET /results/:attemptId` needs the signed-in owner and either a purchase
  (`unlocked_at`) or active premium. It returns aggregates only.
- The report page (`/results/:attemptId`) shows the overall count, six area
  bars, highest/lowest area *within this attempt*, what each area involves,
  related training games (as practice for that game, not as improvement
  claims), version, language, date and limitations.

## Legacy quiz

`POST /api/me/quiz-attempts` returns 410 unless `LEGACY_QUIZ=1` (tests only).
Old IQ attempts stay in the database and show on the account page, marked as
from the earlier version. The legacy UI is removed; `src/quiz/quizData.js` is
kept only so the scoring tests can check the old answer key.

## Not done / open

- The bank is marked as a draft awaiting native review and validation: native review of
  the translated items and a pilot with psychometric analysis are needed
  before any claim beyond "pilot".
- Difficulty is not used for ordering or scoring.
- No time limit per item; total time is recorded only.
