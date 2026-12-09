import { useId, useState } from "react";
import { api } from "../../api";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { formatDate, formatMoney, usePlan } from "../../billing/plan";
import LocaleLink from "../LocaleLink";

const ERRORS = {
  already_member: ["post.checkout.err_member", "You already have an active membership. Log in to see your result."],
  already_unlocked: ["post.checkout.err_unlocked", "This result is already unlocked. Log in to see it."],
  consent_required: ["post.checkout.err_consent", "Please read the terms and tick the box to continue."],
};

/**
 * The purchase screen after the quiz. Everything the buyer agrees to is on
 * this screen in plain words: the price today, what it includes, the trial
 * length, the monthly price and its first date, and how to cancel. Prices
 * and dates come from the server. No timers, no reviews, no discounts.
 */
/** Opens the provider's hosted payment page; some providers expect a POSTed form. */
function goToProvider({ url, method = "GET", fields = {} }) {
  if (method !== "POST") return window.location.assign(url);
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = String(value);
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export default function Checkout({ getAttemptId }) {
  const { t, lang } = useI18n();
  const { plan, error: planError } = usePlan();
  const consentId = useId();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (planError || (plan && !plan.available)) {
    return (
      <section className="pq-checkout pq-wrap">
        <p className="auth-error" role="alert">
          {t("post.checkout.unavailable", "Payment is unavailable right now. Please try again in a few minutes.")}
        </p>
      </section>
    );
  }
  if (!plan) return null;

  const today = formatMoney(plan.initialMinor, plan.currency, lang);
  const monthly = formatMoney(plan.renewalMinor, plan.currency, lang);
  const date = formatDate(plan.firstRenewalAt, lang);
  const values = { today, monthly, date, days: plan.introDays };

  const pay = async () => {
    if (!agreed) return;
    setBusy(true);
    setError(null);
    try {
      const attemptId = await getAttemptId();
      const { redirect } = await api("/checkout", {
        method: "POST",
        body: { attemptId, lang, consent: { accepted: true, termsVersion: plan.termsVersion } },
      });
      goToProvider(redirect);
    } catch (err) {
      const [key, fallback] = ERRORS[err.code] || [
        "post.checkout.unavailable",
        "Payment is unavailable right now. Please try again in a few minutes.",
      ];
      setError({ text: t(key, fallback), login: err.code === "already_member" || err.code === "already_unlocked" });
      setBusy(false);
    }
  };

  return (
    <section className="pq-checkout">
      {plan.testMode && (
        <div className="pq-testmode" role="note">
          {t("post.checkout.testmode", "Test mode: no real payment will be taken.")}
        </div>
      )}
      <div className="pq-wrap pq-checkout-wrap">
        <h1 className="pq-offer-title">{t("post.checkout.title", "Your result is ready")}</h1>
        <p className="pq-checkout-lead">
          {t("post.checkout.lead_r", "Unlock your full reasoning report. Here is exactly what you pay and when.")}
        </p>

        <div className="pq-bill">
          <div className="pq-bill-row">
            <div>
              <strong>{t("post.checkout.today", "Today")}</strong>
              <ul>
                <li>{t("pricing.item_report_r", "Your full reasoning report, yours to keep")}</li>
                <li>{fill(t("post.checkout.inc_premium", "{days} days of premium membership"), values)}</li>
              </ul>
            </div>
            <strong className="pq-bill-amount">{today}</strong>
          </div>
          <div className="pq-bill-row">
            <div>
              <strong>{fill(t("post.checkout.from", "From {date}"), values)}</strong>
              <p>{t("post.checkout.renews", "Premium membership, renewed monthly until you cancel")}</p>
            </div>
            <strong className="pq-bill-amount">
              {fill(t("post.checkout.per_month", "{monthly} / month"), values)}
            </strong>
          </div>
        </div>

        <div className="pq-cancel-terms">
          <h2>{t("post.checkout.cancel_title", "Cancelling")}</h2>
          <p>
            {fill(
              t(
                "post.checkout.cancel_body_r",
                "You can cancel at any time on your account page. Cancel before {date} and you will not be charged {monthly}. After you cancel, premium stays on until the end of the period you paid for, and your report stays yours.",
              ),
              values,
            )}
          </p>
        </div>

        <label className="pq-consent" htmlFor={consentId}>
          <input
            id={consentId}
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          <span>
            {fill(
              t(
                "post.checkout.consent",
                "I agree to pay {today} today. Unless I cancel before {date}, I will be charged {monthly} on {date} and then {monthly} every month until I cancel.",
              ),
              values,
            )}
          </span>
        </label>

        <button
          type="button"
          className="primary-btn pq-pay-btn"
          onClick={pay}
          disabled={!agreed || busy}
          aria-disabled={!agreed || busy}
        >
          {fill(t("post.checkout.pay", "Pay {today}"), values)}
        </button>
        {error && (
          <p className="auth-error" role="alert">
            {error.text}{" "}
            {error.login && (
              <LocaleLink to="/login" className="auth-link">
                {t("post.checkout.login", "Log in")}
              </LocaleLink>
            )}
          </p>
        )}
        <p className="pq-secure">
          {t("post.checkout.secure", "You pay on the payment provider's secure page. We never see your card details.")}
        </p>
      </div>
    </section>
  );
}
