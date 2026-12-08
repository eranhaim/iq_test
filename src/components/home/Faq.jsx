import { useState } from "react";
import { fill, useI18n } from "../../i18n/I18nProvider";
import { formatMoney, usePlan } from "../../billing/plan";

const FAQ_COLUMNS = [
  [
    {
      key: 1,
      qKey: "faq.q1b",
      aKey: "faq.a1b",
      q: "What do I pay for?",
      a: "Taking the test is free. For {today} you unlock your IQ score, which stays yours, and get {days} days of premium membership. After that, membership costs {monthly} a month until you cancel.",
    },
    {
      key: 2,
      aKey: "faq.a2b",
      q: "How do I cancel my subscription?",
      a: "Log in with your email (we send you a code), open My account and choose Cancel membership. You won't be charged again. Premium stays on until the end of the period you paid for, and your IQ score stays yours.",
    },
    {
      key: 3,
      q: "Are my results private?",
      aKey: "faq.a3b",
      a: "Yes. Your result is visible only to you, in your account.",
    },
    {
      key: 4,
      q: "What is a good IQ score?",
      a: "The average IQ score is 100, and most people score between 85 and 115. A score above 100 is above average, while 130 or higher is within approximately the top 2%.",
    },
  ],
  [
    {
      key: 5,
      q: "Can you increase your IQ score?",
      a: "Your score can improve with education, regular mental practice, quality sleep and good health. Training can also strengthen skills such as memory, focus and pattern recognition.",
    },
    {
      key: 6,
      q: "Where do I find my results?",
      aKey: "faq.a6b",
      a: "Once unlocked, your IQ score is on your account page. Log in with the email you paid with.",
    },
    {
      key: 7,
      q: "Does IQ change with age?",
      a: "IQ is generally stable, but it can change over time. Processing speed may decline with age, while vocabulary and accumulated knowledge can continue to grow.",
    },
    {
      key: 8,
      q: "Do you inherit your IQ from your parents?",
      a: "Genetics play a role, but IQ is not determined by genes alone. Education, health, environment and life experiences also influence cognitive development.",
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
