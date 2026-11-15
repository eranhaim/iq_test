import { fill, useI18n } from "../../i18n/I18nProvider";
import LocaleLink from "../../components/LocaleLink";
import { OFFER } from "../../config/offer";

export default function Pricing() {
  const { t } = useI18n();

  return (
    <section id="pricing" className="pricing-section container">
      <div className="pricing-copy">
        <h2>{t("pricing.title", "Everything you need in one plan.")}</h2>
        <p>
          {t(
            "pricing.subtitle",
            "Get full access for your first month at $1. Cancel anytime.",
          )}
        </p>
        <ul className="check-list compact">
          <li>
            {t("pricing.item1", "Detailed IQ score and results breakdown")}
          </li>
          <li>{t("pricing.item2", "Complete cognitive profile")}</li>
          <li>
            {t(
              "pricing.item3",
              "Additional assessments for deeper personal insights",
            )}
          </li>
          <li>{t("pricing.item4", "17 courses with 35+ hours of lessons")}</li>
          <li>
            {t("pricing.item5", "Brain training games with 150+ exercises")}
          </li>
          <li>{t("pricing.item6", "Shareable certificate")}</li>
        </ul>
      </div>
      <div className="pricing-card">
        <div className="card-tag">{t("pricing.cardtag", "Membership")}</div>
        <div className="price-row">
          <div>
            <span>{t("pricing.today", "Today")}</span>
            <strong>{OFFER.firstPriceLong}</strong>
            <small>{t("pricing.trial", "first month")}</small>
          </div>
          <div>
            <span>{t("pricing.then", "Then")}</span>
            <strong>{OFFER.renewalPriceLong}</strong>
            <small>{t("pricing.period", "every month")}</small>
          </div>
        </div>
        <LocaleLink to="/quiz" className="btn btn-primary full">
          {t("pricing.cta", "Start My IQ Test")}
        </LocaleLink>
        <p>
          {fill(
            t(
              "pricing.note",
              "Your first month costs {first}. Unless you cancel before it ends, your membership renews automatically at {renewal} every month.",
            ),
            { first: OFFER.firstPriceLong, renewal: OFFER.renewalPriceLong },
          )}
        </p>
      </div>
    </section>
  );
}
