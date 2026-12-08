# How the quiz is scored (and what the number is not)

## How it works

1. The browser shows the quiz from `src/quiz/quizData.js`. That file has the
   questions and options only. **It has no correct answers.**
2. After the last question the browser sends the answer sheet
   (`{ q1: optionIndex, … q40: optionIndex }`) to `POST /api/me/quiz-attempts`.
3. The server (`server/src/quiz/scoring.js`) rejects the sheet unless it answers
   every question exactly once with a valid option index. Then it scores it
   against `server/src/quiz/answerKey.js` and stores `correct`, `total` and `iq`.
   Any score the client sends is ignored.
4. The response contains only the attempt id. The score is returned only by
   `GET /api/me`, only to the signed-in owner of the attempt, and only while
   they have an active membership (`hasAccess` in `server/src/routes/me.js`).
5. Each browser or account can save at most 10 attempts a day, so the key
   cannot be probed by changing one answer at a time.

33 of the 40 questions are scored. Not scored: the Likert statements (q4, q10,
q37, q38), age (q39), education (q40), and q36 (no art or answer yet).

## The formula

```
IQ = round(85 + 65 × correct / scored)     → 0% = 85, 50% ≈ 118, 100% = 150
```

It lives only in `server/src/iq.js`.

## Limitations

The number is a product estimate. **It is not a validated IQ score.**

- **Not normed.** No reference population. 100 does not mean "average of
  test takers" and the spread is not a standard deviation of 15.
- **Straight line.** Every question counts the same, whatever its difficulty.
- **Floor and ceiling.** The lowest possible result is 85 and the highest is
  150, so the formula cannot report a score outside that range.
- **Ignores age, time taken and guessing.** With 5 to 6 options per question,
  random answers already score about 90.
- **Not validated.** It has not been compared with any established IQ test,
  and its reliability (same person, same result) has not been measured.
- **Some items test recall of content shown earlier in the quiz**
  (digit sequences, the memorized word) rather than reasoning.

Do not describe the result as clinical, diagnostic, or scientifically or
psychometrically validated. The footer already says the test is for
entertainment or educational purposes only.

## Changing questions

When you add, remove or reorder a question or its options, edit both
`src/quiz/quizData.js` and `server/src/quiz/answerKey.js`. `npm test` in
`server/` fails if they disagree.

The correct answers are still in the git history from before they moved to
the server. Anyone with access to the repository can read them. Consider
changing or reordering the options before a public launch.
