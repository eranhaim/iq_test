import { useEffect, useRef, useState } from "react";
import { track } from "../../api";
import { useI18n } from "../../i18n/I18nProvider";

const MEASURES = [
  ["memory", "Memory"],
  ["speed", "Speed"],
  ["reaction", "Reaction"],
  ["concentration", "Concentration"],
  ["logic", "Logic"],
];
const TICK_MS = 110;
const WARNING_AT = 25;
const RECALL_AT = 90;

const RING_R = 44;
const RING_C = 2 * Math.PI * RING_R;

function Ring({ percent }) {
  return (
    <div className="pq-ring" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={RING_R} className="pq-ring-track" />
        <circle
          cx="50"
          cy="50"
          r={RING_R}
          className="pq-ring-fill"
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - percent / 100)}
        />
      </svg>
      <span>{percent}%</span>
    </div>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Lock() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 7V5a2.5 2.5 0 015 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

const REVIEWS = [
  ["card1", "★★★★★", "Coincidence? I don’t think so!", "Your test is accurate - the IQ I got matches my real one within 3%.", "Mirekiq · Czechia"],
  ["card2", "★★★★☆", "Fun and interesting", "Fun, quick and easy. Although I really wonder how accurate this is.", "Mbdaking · United States"],
  ["card3", "★★★★★", "Short but challenging", "It was short but challenging. Really enjoyed it.", "E.B. · Greece"],
];

export default function Calculating({ onDone }) {
  const { t } = useI18n();
  const [percent, setPercent] = useState(0);
  const [modal, setModal] = useState(null);
  const shown = useRef({ warning: false, recall: false });

  // One tick per render, pausing for the two pop-ups.
  useEffect(() => {
    if (modal) return undefined;
    if (percent === WARNING_AT && !shown.current.warning) {
      shown.current.warning = true;
      setModal("warning");
      return undefined;
    }
    if (percent === RECALL_AT && !shown.current.recall) {
      shown.current.recall = true;
      setModal("recall");
      return undefined;
    }
    if (percent >= 100) {
      const id = setTimeout(onDone, 800);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => setPercent((p) => p + 1), TICK_MS);
    return () => clearTimeout(id);
  }, [percent, modal, onDone]);

  const answerRecall = (word) => {
    track("funnel_step", { stage: "recall", correct: word === "elephant" });
    setModal(null);
  };

  const doneCount = Math.floor(percent / 20);

  return (
    <section className="pq-wrap pq-calc">
      <div className="pq-calc-card">
        <div className="pq-calc-top">
          <div>
            <h1>
              {t("post.calc.title", "Calculating your")}{" "}
              <span className="pq-hl">{t("post.calc.title_hl", "IQ score...")}</span>
            </h1>
            <p>
              {t(
                "post.calc.subtitle",
                "Hang tight while we analyze your answers across the 5 key measures of intelligence...",
              )}
            </p>
          </div>
          <Ring percent={percent} />
        </div>
        <ol className="pq-measures">
          {MEASURES.map(([key, label], i) => (
            <li
              key={key}
              className={i < doneCount ? "is-done" : i === doneCount ? "is-current" : ""}
            >
              {i < doneCount && <Check />}
              {t(`post.calc.${key}`, label)}
            </li>
          ))}
        </ol>
      </div>

      <div className="pq-reviews">
        {REVIEWS.map(([id, stars, title, text, author]) => (
          <article key={id} className="review-card pq-review">
            <div className="review-top">
              <span className="rating">{stars}</span>
              <span className="invited-badge">{t("reviews.badge", "Invited")}</span>
            </div>
            <h3>{t(`reviews.${id}.title`, title)}</h3>
            <p>{t(`reviews.${id}.text`, text)}</p>
            <span className="review-author">{t(`reviews.${id}.author`, author)}</span>
          </article>
        ))}
      </div>
      <p className="pq-trustline">
        {t(
          "reviews.trustline",
          "Rated 4.1 / 5 based on 151,263 reviews. Showing our 3, 4 & 5 star reviews.",
        )}
      </p>

      {modal && (
        <div className="pq-overlay">
          <div className="pq-modal" role="dialog" aria-modal="true" aria-labelledby="pq-modal-title">
            {modal === "warning" ? (
              <>
                <h2 id="pq-modal-title" className="pq-modal-warning">
                  {t("post.warn.title", "Warning")}
                </h2>
                <p>
                  {t(
                    "post.warn.text",
                    "Your results may surprise you. Your IQ report reveals hidden strengths and areas for growth - a powerful tool for unlocking your potential.",
                  )}
                </p>
                <p className="pq-modal-note">
                  <Lock />
                  {t("post.warn.private", "Your results are confidential and only yours.")}
                </p>
                <button
                  type="button"
                  className="primary-btn pq-modal-btn"
                  autoFocus
                  onClick={() => setModal(null)}
                >
                  {t("post.warn.ok", "I understand")}
                </button>
              </>
            ) : (
              <>
                <span className="pq-modal-rule" aria-hidden="true" />
                <h2 id="pq-modal-title">
                  {t("post.recall.title", "The second word you memorized was...")}
                </h2>
                <div className="pq-recall">
                  <button type="button" onClick={() => answerRecall("elephant")}>
                    {t("quiz.word2.word", "Elephant")}
                  </button>
                  <button type="button" onClick={() => answerRecall("tiger")}>
                    {t("post.recall.tiger", "Tiger")}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
