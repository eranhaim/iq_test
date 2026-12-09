import { useI18n } from "../../i18n/I18nProvider";
import LocaleLink from "../../components/LocaleLink";

/** Illustrative area shares for the example card: not a real person's result. */
const SAMPLE = [
  ["LOG", "Logical reasoning", 70],
  ["NUM", "Numerical reasoning", 60],
  ["ABS", "Abstract reasoning", 80],
  ["SPA", "Spatial reasoning", 50],
  ["MEM", "Visual memory", 60],
  ["VER", "Verbal reasoning", 90],
];

export default function Hero() {
  const { t } = useI18n();

  return (
    <section className="hero container">
      <div className="hero-copy">
        <h1>{t("hero.title_r", "See how you reason, area by area.")}</h1>
        <p>
          {t(
            "hero.subtitle_r",
            "60 questions in six areas: logic, numbers, abstract patterns, spatial thinking, visual memory and verbal reasoning. Get a clear report of your answers in each area.",
          )}
        </p>
        <LocaleLink to="/quiz" className="btn btn-primary large">
          {t("hero.cta_r", "Start the assessment")}
        </LocaleLink>
      </div>
      <div className="hero-visual">
        <div className="result-card">
          <div className="result-header">{t("hero.sample_r", "Example report")}</div>
          <ul className="hero-areas" aria-label={t("hero.sample_aria_r", "Example report: share correct in each area")}>
            {SAMPLE.map(([id, name, share]) => (
              <li key={id}>
                <span>{t(`assessment.domain.${id}.name`, name)}</span>
                <span className="hero-area-bar" aria-hidden="true">
                  <span style={{ width: `${share}%` }} />
                </span>
              </li>
            ))}
          </ul>
          <div className="result-meta">
            <span>{t("hero.meta_r", "Illustrative example · 60 questions · about 30–40 minutes")}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
