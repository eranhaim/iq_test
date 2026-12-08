import { fill, useI18n } from "../../i18n/I18nProvider";
import { MARKETING } from "../../config/offer";
import { BrandList } from "../home/PressStrip";

export default function SocialProof({ onNext }) {
  const { t } = useI18n();

  return (
    <section className="pq-wrap pq-proof">
      <div className="pq-proof-grid">
        <div className="pq-proof-copy">
          <h1>
            <span className="pq-hl">
              {fill(t("post.proof.title_hl", "{count} people"), {
                count: MARKETING.peopleTested,
              })}
            </span>{" "}
            {t("post.proof.title", "have discovered their IQ score with yourIQ")}
          </h1>
          <div className="pq-stars" aria-label="5 stars">★★★★★</div>
          <div className="pq-proof-stats">
            <div>
              <strong>{MARKETING.testsToday}</strong>
              <span>{t("post.proof.today", "took the test today")}</span>
            </div>
            <div>
              <strong>{MARKETING.testsCompleted}</strong>
              <span>{t("post.proof.completed", "tests completed")}</span>
            </div>
          </div>
        </div>

        <figure className="pq-quote">
          <blockquote>
            <p className="pq-quote-title">
              “{t("reviews.card1.title", "Coincidence? I don’t think so!")}”
            </p>
            <p>
              {t(
                "reviews.card1.text",
                "Your test is accurate - the IQ I got matches my real one within 3%.",
              )}
            </p>
          </blockquote>
          <figcaption>{t("reviews.card1.author", "Mirekiq · Czechia")}</figcaption>
        </figure>
      </div>

      <div className="pq-press">
        <p>{t("post.proof.featured", "yourIQ has been featured on")}</p>
        <div className="press-carousel" dir="ltr">
          <div className="press-track">
            <BrandList />
            <BrandList hidden />
          </div>
        </div>
      </div>

      <button type="button" className="primary-btn pq-continue" onClick={onNext}>
        {t("quiz.continue", "Continue")}
      </button>
    </section>
  );
}
