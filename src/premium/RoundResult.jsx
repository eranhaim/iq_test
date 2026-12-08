import { fill, useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";
import { ARTICLES, GAME_TEXT, articleText } from "./content";
import { clueLabel } from "./games/LaunchOrder";
import { Counterexample } from "./games/RuleMachine";
import { boardRows, percent } from "./lib";
import { DOCK_SYMBOLS, Glyph, WINDOW_SHAPES } from "./Symbols";

const seqText = (cells) => cells.join("–");

/** A small board marking what was right, missed and wrongly marked. */
function MiniBoard({ rows, cols, render, classFor }) {
  return (
    <div className="tr-mini" style={{ "--cols": cols }} dir="ltr" aria-hidden="true">
      {boardRows(rows, cols).flat().map((cell) => (
        <span key={cell} className={`tr-mini-cell ${classFor(cell)}`}>
          {render(cell)}
        </span>
      ))}
    </div>
  );
}

function Legend() {
  const { t } = useI18n();
  return (
    <ul className="tr-legend">
      <li><span className="tr-mini-cell is-hit" /> {t("result.legend.hit", "Found")}</li>
      <li><span className="tr-mini-cell is-miss" /> {t("result.legend.miss", "Missed")}</li>
      <li><span className="tr-mini-cell is-false" /> {t("result.legend.false", "Marked by mistake")}</li>
    </ul>
  );
}

/** The headline and breakdown for each game, from the server's details. */
function Breakdown({ round }) {
  const { t } = useI18n();
  const d = round.result.details;
  const it = round.item;
  switch (round.game) {
    case "lightTrail":
      return (
        <>
          <p className="tr-key">{fill(t("result.positionCount", "Tiles in the correct sequence position: {correct} of {total}"), d)}</p>
          <dl className="tr-compare">
            <div><dt>{t("result.lightTrail.shown", "Shown")}</dt><dd dir="ltr"><bdi>{seqText(d.sequence)}</bdi></dd></div>
            <div><dt>{t("result.lightTrail.yours", "Your order")}</dt><dd dir="ltr"><bdi>{seqText(d.selections)}</bdi></dd></div>
          </dl>
        </>
      );
    case "shiftedWindow":
      return (
        <>
          <p className="tr-key">
            {fill(t("result.targetCount", "Matches found: {hits} of {targets}"), { hits: d.hits, targets: d.changes })} ·{" "}
            {fill(t("result.falseMarks", "Incorrect marks: {count}"), { count: d.falseMarks })}
          </p>
          <MiniBoard
            rows={it.rows}
            cols={it.cols}
            render={(cell) => <Glyph shape={WINDOW_SHAPES[it.after[cell - 1]]} />}
            classFor={(cell) =>
              d.changed.includes(cell) ? (d.marks.includes(cell) ? "is-hit" : "is-miss") : d.marks.includes(cell) ? "is-false" : ""}
          />
          <Legend />
        </>
      );
    case "launchOrder":
      return (
        <>
          <p className="tr-key">{fill(t("result.clueCount", "Clues satisfied: {met} of {total}"), d)}</p>
          <ol className="tr-order-line" aria-label={t("result.yourOrder", "Your order")}>
            {d.order.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ol>
          <ul className="tr-clue-results">
            {it.clues.map((c, i) => (
              <li key={i} className={d.clues[i].met ? "is-good" : "is-bad"}>
                <span aria-hidden="true">{d.clues[i].met ? "✓" : "✗"}</span>{" "}
                {clueLabel(t, c)}
                <span className="sr-only">
                  {" "}
                  {d.clues[i].met ? t("result.clueMet", "satisfied") : t("result.clueBroken", "not satisfied")}
                </span>
              </li>
            ))}
          </ul>
        </>
      );
    case "ruleMachine":
      return (
        <>
          <p className="tr-key">
            {fill(t("result.ruleCount", "Correct on the first try: {correct} of {total}"), d)}
          </p>
          <ol className="tr-rule-results">
            {d.items.map((r, i) => (
              <li key={i} className={r.correct ? "is-good" : "is-bad"}>
                <span aria-hidden="true">{r.correct ? "✓" : "✗"}</span>{" "}
                {r.correct ? t("game.ruleMachine.result.success", "This rule fits every example.") : <Counterexample ce={r.counterexample} />}
              </li>
            ))}
          </ol>
        </>
      );
    case "sumTrail":
      return (
        <>
          <p className="tr-key">
            {d.solved
              ? t("game.sumTrail.result.success", "You reached the target.")
              : fill(t("result.sumMismatch", "Your sum was {sum}. The target was {target}."), d)}
          </p>
          <p dir="ltr" className="tr-order-line">
            <bdi>{d.path.map((c) => it.board[c - 1]).join(" + ")} = {d.sum}</bdi>
          </p>
        </>
      );
    case "dockScan":
      return (
        <>
          <p className="tr-key">
            {fill(t("result.targetCount", "Matches found: {hits} of {targets}"), d)} ·{" "}
            {fill(t("result.falseMarks", "Incorrect marks: {count}"), { count: d.falseMarks })}
          </p>
          <MiniBoard
            rows={it.rows}
            cols={it.cols}
            render={(cell) => <Glyph {...DOCK_SYMBOLS[it.board[cell - 1]]} />}
            classFor={(cell) =>
              d.targetCells.includes(cell) ? (d.marks.includes(cell) ? "is-hit" : "is-miss") : d.marks.includes(cell) ? "is-false" : ""}
          />
          <Legend />
        </>
      );
    case "signalHold":
      return (
        <>
          <p className="tr-key">{fill(t("result.reactionCounts", "Hits: {hits} of 6. Correct holds: {holds} of 4. Early presses: {early}."), d)}</p>
          <p>
            {d.medianRt != null
              ? fill(t("result.medianRt", "Median reaction time on hits: {ms} ms"), { ms: Math.round(d.medianRt) })
              : t("result.medianRtNone", "A median reaction time is shown from three hits.")}
          </p>
          <ol className="tr-outcomes" aria-label={t("result.trials", "Trials")}>
            {d.outcomes.map((o, i) => (
              <li key={i} className={`is-${o}`}>
                <span className="sr-only">{fill(t("result.trialN", "Trial {n}:"), { n: i + 1 })} </span>
                {t(`result.outcome.${o}`, { hit: "Hit", hold: "Hold", miss: "Miss", falseAlarm: "Pressed on a distractor", early: "Early" }[o])}
              </li>
            ))}
          </ol>
        </>
      );
    default:
      return null;
  }
}

/**
 * Result and feedback: a headline number, the breakdown, one explanation,
 * the difficulty suggestion and what to do next. Readable without colour.
 */
export default function RoundResult({ round, onAcceptLevel, actions }) {
  const { t, lang } = useI18n();
  const r = round.result;
  const text = GAME_TEXT[round.game];
  const rec = round.kind === "scored" ? r.recommendation : null;
  const article = ARTICLES.find((a) => a.id === text.article);

  return (
    <section className="tr-result" aria-labelledby="result-title">
      <h2 id="result-title" className="tr-result-title">
        {round.kind === "tutorial"
          ? t("result.tutorialDone", "Example finished (not scored)")
          : round.kind === "practice"
            ? t("result.practiceDone", "Practice finished (not counted)")
            : fill(t("result.title", "Level {level} result"), { level: round.level })}
      </h2>
      <p className="tr-big" aria-label={fill(t("result.scoreLabel", "Score {score}"), { score: percent(r.raw) })}>
        {percent(r.raw)}
      </p>
      <div className="tr-breakdown">
        <Breakdown round={round} />
      </div>
      <p className="tr-strategy">
        <strong>{t("result.tip", "Tip:")}</strong> {t(`game.${round.game}.strategy`, text.strategy)}
      </p>

      {rec?.offer === "up" && (
        <div className="tr-offer" role="status">
          <p>{t("level.offerUp", "Try a harder level?")}</p>
          <button type="button" className="tr-btn tr-btn-secondary" onClick={() => onAcceptLevel(rec.suggestedLevel)}>
            {fill(t("level.goTo", "Switch to level {level}"), { level: rec.suggestedLevel })}
          </button>
        </div>
      )}
      {rec?.offer === "down" && (
        <div className="tr-offer" role="status">
          <p>{t("level.offerDown", "You can try an easier level.")}</p>
          <button type="button" className="tr-btn tr-btn-secondary" onClick={() => onAcceptLevel(rec.suggestedLevel)}>
            {fill(t("level.goTo", "Switch to level {level}"), { level: rec.suggestedLevel })}
          </button>
        </div>
      )}

      <div className="tr-actions tr-result-actions">{actions}</div>

      {article && (
        <p className="tr-related">
          {t("result.related", "Related:")}{" "}
          <LocaleLink to={`/train/learn/${article.id}`}>{articleText(article, lang).title}</LocaleLink>
        </p>
      )}
    </section>
  );
}
