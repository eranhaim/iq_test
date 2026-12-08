import { useI18n } from "../../i18n/I18nProvider";

/**
 * What the unlocked result contains, and what the number is not. Only what
 * the product shows (score, correct answers, date); see docs/scoring.md.
 */
export default function Insights() {
  const { t } = useI18n();

  return (
    <section className="insights container">
      <div className="insight-copy">
        <h2>{t("insights.title2", "What you get, and what it means.")}</h2>
        <p>
          {t(
            "insights.subtitle2",
            "The server scores your answers. Your result shows a clear number, without inflated claims.",
          )}
        </p>
        <ul className="check-list">
          <li>{t("insights.item1b", "Your estimated IQ score")}</li>
          <li>{t("insights.item2b", "How many of the scored questions you answered correctly")}</li>
          <li>{t("insights.item3b", "Your result saved in your account, even after membership ends")}</li>
        </ul>
        <p className="fine-print">
          {t(
            "insights.limit",
            "The score is an estimate from this test. It is not a clinical or standardised IQ assessment, and it is not compared against a reference population.",
          )}
        </p>
      </div>
      <div className="score-panel">
        <div className="panel-heading">{t("insights.sample", "Example result")}</div>
        <div className="stats-row">
          <div>
            <span className="muted">{t("report.score", "Your IQ score")}</span>
            <strong>120</strong>
          </div>
          <div>
            <span className="muted">{t("insights.correct", "Correct answers")}</span>
            <strong dir="ltr">27 / 33</strong>
          </div>
        </div>
        <p className="fine-print">{t("insights.sampleNote", "Illustrative numbers, not a real person's result.")}</p>
      </div>
    </section>
  );
}
