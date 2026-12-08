import { useI18n } from "../../i18n/I18nProvider";
import { comparisonColumns } from "../../quiz/iq";

// Columns step up left to right, like a podium.
const HEIGHTS = ["78%", "89%", "100%"];

function Silhouette() {
  return (
    <svg className="pq-silhouette" viewBox="0 0 120 150" aria-hidden="true">
      <circle cx="60" cy="48" r="26" />
      <path d="M8 150c2-38 22-62 52-62s50 24 52 62z" />
    </svg>
  );
}

/** The visitor's hidden score between the two famous people around it. */
export default function CelebrityChart({ iq }) {
  const { t } = useI18n();
  const columns = comparisonColumns(iq);

  return (
    <div className="pq-chart" role="img" aria-label={t("post.offer.chart_label", "Your IQ compared with famous people")}>
      {columns.map((col, i) => {
        const you = col.id === "you";
        return (
          <div key={col.id} className={`pq-col${you ? " is-you" : ""}`}>
            <span className="pq-col-label">
              {you ? t("post.offer.you", "You") : `IQ ${col.iq}`}
            </span>
            <div className="pq-col-card" style={{ height: HEIGHTS[i] }}>
              {you ? (
                <>
                  <strong className="pq-col-hidden">???</strong>
                  <Silhouette />
                </>
              ) : (
                <img src={`/assets/portraits/${col.id}.jpg`} alt="" loading="eager" />
              )}
            </div>
            <span className="pq-col-name">
              {you ? " " : t(`historical.${col.id}`, col.name)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
