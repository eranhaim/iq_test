import { useEffect, useState } from "react";
import { api } from "../../api";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { MARKETING, OFFER } from "../../config/offer";
import CelebrityChart from "./CelebrityChart";

const DEADLINE_KEY = "yourIQ.offerDeadline";

/** Offer countdown; the deadline survives a refresh within this tab. */
function useCountdown(minutes) {
  const [deadline] = useState(() => {
    try {
      const saved = Number(sessionStorage.getItem(DEADLINE_KEY));
      if (saved > Date.now()) return saved;
      const next = Date.now() + minutes * 60 * 1000;
      sessionStorage.setItem(DEADLINE_KEY, String(next));
      return next;
    } catch {
      return Date.now() + minutes * 60 * 1000;
    }
  });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.round((deadline - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

const ICONS = {
  award: "M8 1.5a4 4 0 100 8 4 4 0 000-8zM5.5 9l-1 5.5L8 13l3.5 1.5-1-5.5",
  doc: "M4 1.5h5.5L12 4v10.5H4zM9.5 1.5V4H12M6 7.5h4M6 10h4",
  globe: "M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM1.5 8h13M8 1.5c-2 2-2 11 0 13M8 1.5c2 2 2 11 0 13",
  brain: "M6 2.5a2 2 0 00-2 2 2 2 0 00-1.5 3 2 2 0 001 3.2A2 2 0 006 13.5h.5V2.5zM10 2.5a2 2 0 012 2 2 2 0 011.5 3 2 2 0 01-1 3.2A2 2 0 0110 13.5h-.5V2.5z",
};

function Icon({ d }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

export default function Offer({ iq, getAttemptId }) {
  const { t, lang } = useI18n();
  const timeLeft = useCountdown(OFFER.countdownMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const attemptId = await getAttemptId();
      const { action, fields } = await api("/checkout", {
        method: "POST",
        body: { attemptId, lang },
      });
      // UPay takes a regular form post, so build one and submit it.
      const form = document.createElement("form");
      form.method = "post";
      form.action = action;
      for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    } catch {
      setError(
        t("post.offer.error", "Payment is unavailable right now. Please try again in a few minutes."),
      );
      setBusy(false);
    }
  };

  const items = [
    ["award", "post.offer.item1", "Your IQ score & certificate", OFFER.firstPriceLong],
    ["doc", "post.offer.item2", "Detailed cognitive report"],
    ["globe", "post.offer.item3", "Global & country ranking"],
    ["brain", "post.offer.item4", "150+ brain training exercises"],
  ];

  return (
    <section className="pq-offer">
      <div className="pq-banner">
        <strong>
          {fill(t("post.offer.banner", "IQ score only {price}!"), { price: OFFER.firstPrice })}
        </strong>{" "}
        <span>{t("post.offer.ends", "Offer ends in")}</span>{" "}
        <time className="pq-timer">{timeLeft}</time>
      </div>

      <div className="pq-wrap">
        <h1 className="pq-offer-title">
          {t("post.offer.title", "Congratulations! Your score is ready!")}
        </h1>

        <div className="pq-offer-grid">
          <div className="pq-chart-card">
            <CelebrityChart iq={iq} />
            <div className="pq-chart-stats">
              <div>
                <strong>{MARKETING.averageIq}</strong>
                <span>{t("post.offer.avg", "Average IQ today")}</span>
              </div>
              <div>
                <strong>{MARKETING.testsToday}</strong>
                <span>{t("post.offer.today", "Tests taken today")}</span>
              </div>
              <div>
                <strong dir="ltr">{MARKETING.rating} / 5</strong>
                <span>
                  <span className="pq-star">★</span>{" "}
                  {fill(t("post.offer.reviews", "{count} reviews"), {
                    count: MARKETING.reviewCount,
                  })}
                </span>
              </div>
            </div>
          </div>

          <div className="pq-summary">
            <h2>{t("post.offer.summary", "Your summary")}</h2>
            <ul>
              {items.map(([icon, key, fallback, price]) => (
                <li key={key}>
                  <Icon d={ICONS[icon]} />
                  <span>{t(key, fallback)}</span>
                  <strong className={price ? "" : "is-included"}>
                    {price || t("post.offer.included", "Included")}
                  </strong>
                </li>
              ))}
            </ul>
            <p className="pq-terms">
              {fill(
                t(
                  "post.offer.terms",
                  "Get your first month for just {first}. After that, we'll charge {renewal} every month until you cancel.",
                ),
                { first: OFFER.firstPriceLong, renewal: OFFER.renewalPriceLong },
              )}
            </p>

            <div className="pq-pay">
              <div className="pq-total">
                <span>{t("post.offer.total", "Total due:")}</span>
                <strong>{OFFER.firstPriceLong}</strong>
              </div>
              <button type="button" className="primary-btn pq-pay-btn" onClick={pay} disabled={busy}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <rect x="2.5" y="5" width="19" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <path d="M2.5 9.5h19" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                {t("post.offer.pay", "Pay with card")}
              </button>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <p className="pq-secure">
                {t("post.offer.secure", "Secure payment. Cancel anytime.")}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
