import { useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { formatMoney, usePlan } from "../../billing/plan";

const FAQ_COLUMNS = [
  [
    {
      key: 1,
      qKey: "faq.q1b",
      aKey: "faq.a1_r",
      q: "What do I pay for?",
      a: "Taking the assessment is free. For {today} you unlock your full report, which stays yours, and get {days} days of premium membership. After that, membership costs {monthly} a month until you cancel.",
    },
    {
      key: 2,
      qKey: "faq.q2b",
      aKey: "faq.a2_r",
      q: "How do I cancel my subscription?",
      a: "Log in with your email (we send you a code), open My account and choose Cancel membership. You won't be charged again. Premium stays on until the end of the period you paid for, and your report stays yours.",
    },
    {
      key: 3,
      qKey: "faq.q3b",
      aKey: "faq.a3b",
      q: "Are my results private?",
      a: "Yes. Your result is visible only to you, in your account.",
    },
    {
      key: 4,
      qKey: "faq.q4_r",
      aKey: "faq.a4_r",
      q: "Is this an IQ test?",
      a: "No. It is a reasoning assessment in pilot form, pending psychometric validation. It has no population norms, so it gives no IQ score, percentile or ranking, and it is not a diagnosis.",
    },
  ],
  [
    {
      key: 5,
      qKey: "faq.q5_r",
      aKey: "faq.a5_r",
      q: "Will the training games raise my result?",
      a: "The games are for practising specific tasks. Your score in a game can go up as you practise it, but that doesn't show a change in general ability, and we don't claim it will change your assessment result.",
    },
    {
      key: 6,
      qKey: "faq.q6b",
      aKey: "faq.a6_r",
      q: "Where do I find my results?",
      a: "Once unlocked, your report is linked from your account page. Log in with the email you paid with.",
    },
    {
      key: 7,
      qKey: "faq.q7_r",
      aKey: "faq.a7_r",
      q: "What if I lose my connection or close the page?",
      a: "Your answers are saved as you go. Open the assessment again in the same browser to continue where you left off. A memory question that was interrupted while its board was showing doesn't count, and it isn't held against you.",
    },
    {
      key: 8,
      qKey: "faq.q8_r",
      aKey: "faq.a8_r",
      q: "Which languages can I take it in?",
      a: "Hebrew, English, Spanish, Russian and Italian. The language is fixed once you start, so every question in an attempt is in the same language.",
    },
  ],
];

export default function Faq() {
  const { t, lang } = useI18n();
  const { plan } = usePlan();
  const [openKey, setOpenKey] = useState(1);
  // Prices in answers come from the server's plan.
  const values = plan
    ? {
        today: formatMoney(plan.initialMinor, plan.currency, lang),
        monthly: formatMoney(plan.renewalMinor, plan.currency, lang),
        days: plan.introDays,
      }
    : { today: "…", monthly: "…", days: "…" };

  return (
    <section className="faq container" id="faq">
      <h2>{t("faq.title", "Questions, answered.")}</h2>
      <div className="faq-grid">
        {FAQ_COLUMNS.map((column, columnIndex) => (
          <div className="faq-column" key={columnIndex}>
            {column.map((item) => {
              const isOpen = openKey === item.key;
              return (
                <div
                  className={"faq-item" + (isOpen ? " open" : "")}
                  key={item.key}
                >
                  <button
                    className="faq-question"
                    aria-expanded={isOpen}
                    onClick={() => setOpenKey(isOpen ? null : item.key)}
                  >
                    {t(item.qKey || "faq.q" + item.key, item.q)}
                  </button>
                  <div className="faq-answer">
                    {fill(t(item.aKey || "faq.a" + item.key, item.a), values)}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
