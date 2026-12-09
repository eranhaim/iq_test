import { useI18n } from "../../i18n/I18nProvider";

export default function HowItWorks() {
  const { t } = useI18n();

  return (
    <section id="how-it-works" className="content-section container">
      <div className="section-header centered">
        <h2>{t("how.title_r", "Three simple steps.")}</h2>
        <p>{t("how.subtitle_r", "Take the assessment, unlock your report and keep it in your account.")}</p>
      </div>
      <div className="steps-grid">
        <article className="step-card">
          <div className="step-illustration step-q">?</div>
          <div className="step-num">01</div>
          <h3>{t("step1.title_r", "Take the assessment")}</h3>
          <p>
            {t(
              "step1.text_r",
              "Answer 60 questions in six areas, with a short practice first. Your progress is saved if you need to pause.",
            )}
          </p>
        </article>
        <article className="step-card">
          <div className="profile-pills">
            <span>{t("step2.pill_r", "6 areas")}</span>
          </div>
          <div className="step-num">02</div>
          <h3>{t("step2.title_r", "Get your report")}</h3>
          <p>
            {t(
              "step2.text_r",
              "The server scores your answers. Your report shows how many you answered correctly, overall and in each area.",
            )}
          </p>
        </article>
        <article className="step-card">
          <div className="profile-pills">
            <span>{t("profile.label2", "Your account")}</span>
          </div>
          <div className="step-num">03</div>
          <h3>{t("step3.title2", "Keep your result")}</h3>
          <p>{t("step3.text_r", "Your report stays in your account, and you can take the assessment again whenever you like.")}</p>
        </article>
      </div>
    </section>
  );
}
