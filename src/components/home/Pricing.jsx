import { fill, useI18n } from "../../i18n/I18nProvider";
import LocaleLink from "../../components/LocaleLink";
import { formatMoney, usePlan } from "../../billing/plan";

/** The one plan, with prices from the server. */
export default function Pricing() {
  const { t, lang } = useI18n();
  const { plan } = usePlan();
  if (!plan) return null;

  const values = {
    today: formatMoney(plan.initialMinor, plan.currency, lang),
    monthly: formatMoney(plan.renewalMinor, plan.currency, lang),
    days: plan.introDays,
  };

  return (
    <section id="pricing" className="pricing-section container">
      <div className="pricing-copy">
        <h2>{t("pricing.title2", "One simple plan.")}</h2>
        <p>
          {fill(
            t("pricing.subtitle2", "Take the test for free. Unlock your score for {today}, with {days} days of premium included."),
            values,
          )}
        </p>
        <ul className="check-list compact">
          <li>{t("pricing.item_score", "Your IQ score, yours to keep")}</li>
          <li>{fill(t("post.checkout.inc_premium", "{days} days of premium membership"), values)}</li>
          <li>{t("pricing.item_training", "Premium includes seven training games, a daily workout and your progress history")}</li>
          <li>{t("pricing.item_cancel", "Cancel anytime on your account page")}</li>
        </ul>
      </div>
      <div className="pricing-card">
        <div className="card-tag">{t("pricing.cardtag", "Membership")}</div>
        <div className="price-row">
          <div>
            <span>{t("pricing.today", "Today")}</span>
            <strong>{values.today}</strong>
            <small>{fill(t("pricing.intro", "score + {days} days"), values)}</small>
          </div>
          <div>
            <span>{t("pricing.then", "Then")}</span>
            <strong>{values.monthly}</strong>
            <small>{t("pricing.period", "every month")}</small>
          </div>
        </div>
        <LocaleLink to="/quiz" className="btn btn-primary full">
          {t("pricing.cta", "Start My IQ Test")}
        </LocaleLink>
        <p>
          {fill(
            t(
              "pricing.note2",
              "You pay {today} when you unlock your score. Unless you cancel within {days} days, membership renews at {monthly} and then every month until you cancel.",
            ),
            values,
          )}
        </p>
      </div>
    </section>
  );
}
