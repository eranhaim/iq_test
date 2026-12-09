import { useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";

const COND = {
  O: ["game.ruleMachine.cond.odd", "the number is odd"],
  S: ["game.ruleMachine.cond.lessThan5", "the number is less than 5"],
  T: ["game.ruleMachine.cond.greaterThan4", "the number is greater than 4"],
};

/** A rule in words, from its tree (no answer is ever encoded in the wording). */
export function ruleText(t, rule) {
  switch (rule.op) {
    case "add":
      return rule.n >= 0
        ? fill(t("game.ruleMachine.rule.add", "add {n}"), { n: rule.n })
        : fill(t("game.ruleMachine.rule.subtract", "subtract {n}"), { n: -rule.n });
    case "mul":
      return fill(t("game.ruleMachine.rule.multiply", "multiply by {n}"), { n: rule.n });
    case "id":
      return t("game.ruleMachine.rule.keep", "keep the number");
    case "if":
      return fill(t("game.ruleMachine.rule.ifElse", "if {condition}, {a}; otherwise, {b}"), {
        condition: t(...COND[rule.cond]),
        a: ruleText(t, rule.then),
        b: ruleText(t, rule.else),
      });
    case "seq":
      return fill(t("game.ruleMachine.rule.then", "{a}, then {b}"), {
        a: ruleText(t, rule.steps[0]),
        b: ruleText(t, rule.steps[1]),
      });
    default:
      return "";
  }
}

const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function Counterexample({ ce }) {
  const { t } = useI18n();
  return (
    <p>
      {fill(t("result.counterexample", "This example rules out your choice: input {input} gives {output}."), {
        input: ce.input,
        output: ce.output,
      })}{" "}
      {fill(t("game.ruleMachine.yourRuleGives", "Your choice gives {got}."), { got: ce.got })}
    </p>
  );
}

/**
 * Four items per round. Pick a rule, check it, see whether it fits (and an
 * example that rules out a wrong choice), then go on. Only the first answer
 * to an item counts.
 */
export default function RuleMachine({ round, answer, onDone, busy }) {
  const { t } = useI18n();
  const items = round.item.items;
  const answers = round.answers ?? items.map(() => null);
  const firstOpen = answers.findIndex((a) => !a);
  const [index, setIndex] = useState(firstOpen < 0 ? items.length - 1 : firstOpen);
  const [choice, setChoice] = useState(null);
  const item = items[index];
  const feedback = answers[index];
  const letters = t("game.ruleMachine.letters", "ABCD");

  const next = () => {
    setChoice(null);
    const open = answers.findIndex((a) => !a);
    if (open < 0) onDone();
    else setIndex(open);
  };

  return (
    <div className="tr-game tr-rules">
      {items.length > 1 && (
        <p className="tr-status">
          {fill(t("game.ruleMachine.itemOf", "Item {current} of {total}"), { current: index + 1, total: items.length })}
        </p>
      )}
      <ul className="tr-examples" aria-label={t("game.ruleMachine.examples", "Examples")}>
        {item.examples.map((ex) => (
          <li key={ex.input} dir="ltr">
            <bdi>{ex.input}</bdi> <span aria-hidden="true">→</span>
            <span className="sr-only"> {t("game.ruleMachine.gives", "gives")} </span> <bdi>{ex.output}</bdi>
          </li>
        ))}
      </ul>
      <div className="tr-options" role="radiogroup" aria-label={t("game.ruleMachine.options", "Rules")}>
        {item.options.map((o, i) => {
          const picked = feedback ? feedback.choice === o.id : choice === o.id;
          const isAnswer = feedback && feedback.answer === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={picked}
              className={`tr-option${picked ? " is-selected" : ""}${isAnswer ? " is-answer" : ""}${feedback && picked && !feedback.correct ? " is-wrong" : ""}`}
              onClick={() => !feedback && !busy && setChoice(o.id)}
              aria-disabled={!!feedback}
            >
              <span className="tr-option-letter" aria-hidden="true">{letters[i]}</span>
              <span>{sentence(ruleText(t, o.rule))}</span>
              {isAnswer && <span className="tr-badge">{t("game.ruleMachine.fits", "Fits")}</span>}
            </button>
          );
        })}
      </div>

      <div className="tr-feedback" role="status" aria-live="polite">
        {feedback &&
          (feedback.correct ? (
            <p className="is-good">{t("game.ruleMachine.result.success", "This rule fits every example.")}</p>
          ) : (
            feedback.counterexample && <Counterexample ce={feedback.counterexample} />
          ))}
      </div>

      <div className="tr-actions">
        {feedback ? (
          <button type="button" className="tr-btn tr-btn-primary" onClick={next}>
            {answers.every(Boolean) ? t("game.ruleMachine.seeResult", "See the round result") : t("game.ruleMachine.nextItem", "Next item")}
          </button>
        ) : (
          <button type="button" className="tr-btn tr-btn-primary" onClick={() => answer(index, choice)} disabled={!choice || busy}>
            {t("action.check", "Check answer")}
          </button>
        )}
      </div>
    </div>
  );
}
