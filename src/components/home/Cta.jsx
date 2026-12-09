import { useI18n } from "../../i18n/I18nProvider";
import LocaleLink from "../../components/LocaleLink";

export default function Cta() {
  const { t } = useI18n();

  return (
    <section className="cta container">
      <div className="cta-inner">
        <div className="cta-copy">
          <h2>{t("cta.title_r", "Ready to start?")}</h2>
          <p>{t("cta.subtitle_r", "60 questions. About 30–40 minutes. Free to take.")}</p>
        </div>
        <LocaleLink to="/quiz" className="btn btn-primary large">
          {t("hero.cta_r", "Start the assessment")}
        </LocaleLink>
      </div>
      <p className="cta-note">
        {t("cta.note_r", "The assessment is free to take. Unlocking your report starts a monthly membership; cancel anytime in your account.")}
      </p>
    </section>
  );
}
