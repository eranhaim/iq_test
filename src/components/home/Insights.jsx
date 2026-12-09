import { useI18n } from "../../i18n/I18nProvider";

/** What the unlocked report contains, and what it is not. */
export default function Insights() {
  const { t } = useI18n();

  return (
    <section className="insights container">
      <div className="insight-copy">
        <h2>{t("insights.title2", "What you get, and what it means.")}</h2>
        <p>{t("insights.subtitle_r", "The server scores your answers. Your report shows plain counts, without inflated claims.")}</p>
        <ul className="check-list">
          <li>{t("insights.item1_r", "How many questions you answered correctly, overall")}</li>
          <li>{t("insights.item2_r", "Your results in each of the six areas, with what each area involves")}</li>
          <li>{t("insights.item3_r", "Related training exercises, and your report saved in your account")}</li>
        </ul>
        <p className="fine-print">
          {t(
            "insights.limit_r",
            "This is a reasoning assessment pending psychometric validation. It is not an IQ test, gives no percentile or ranking, and is not a diagnosis.",
          )}
        </p>
      </div>
      <div className="score-panel">
        <div className="panel-heading">{t("insights.sample", "Example result")}</div>
        <div className="stats-row">
          <div>
            <span className="muted">{t("insights.correct", "Correct answers")}</span>
            <strong dir="ltr">41 / 60</strong>
          </div>
          <div>
            <span className="muted">{t("insights.areas_r", "Areas in the report")}</span>
            <strong>6</strong>
          </div>
        </div>
        <p className="fine-print">{t("insights.sampleNote", "Illustrative numbers, not a real person's result.")}</p>
      </div>
    </section>
  );
}
