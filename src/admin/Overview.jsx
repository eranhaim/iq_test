import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import BarChart from "./BarChart";
import { compactCount, count, money, pct } from "./format";

const RANGES = [7, 30, 90, 365];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const monthLabel = (ym) => {
  const [y, m] = ym.split("-");
  return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`;
};
const dayLabel = (ymd) => {
  const [, m, d] = ymd.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`;
};

function Tile({ label, value, note }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <strong className="tile-value">{value}</strong>
      {note && <span className="tile-note">{note}</span>}
    </div>
  );
}

function Funnel({ funnel }) {
  const steps = [
    ["Visited the site", funnel.visited],
    ["Started the quiz", funnel.startedQuiz],
    ["Finished the quiz", funnel.finishedQuiz],
    ["Gave their email", funnel.gaveEmail],
    ["Created an account", funnel.signedUp],
    ["Started checkout", funnel.startedCheckout],
    ["Paid", funnel.paid],
  ];
  const first = steps[0][1];
  return (
    <figure className="chart">
      <figcaption>
        <h3>Conversion funnel</h3>
        <p>Unique browsers reaching each step. Percent is of visitors.</p>
      </figcaption>
      <div className="funnel">
        {steps.map(([label, value]) => (
          <div key={label} className="funnel-row" title={`${label}: ${count(value)}`}>
            <span className="funnel-label">{label}</span>
            <div className="funnel-track">
              <div
                className="funnel-bar"
                style={{ width: first ? `${(value / first) * 100}%` : 0 }}
              />
            </div>
            <span className="funnel-value">
              {count(value)} <small>{pct(value, first)}</small>
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export default function Overview() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api(`/admin/overview?days=${days}`)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [days]);

  if (error) return <p className="admin-error">Couldn't load stats: {error}</p>;
  if (!data) return <p className="admin-muted">Loading…</p>;
  const { totals, monthlyRevenue, daily, funnel } = data;
  const rangeName = days === 365 ? "last 12 months" : `last ${days} days`;

  return (
    <>
      <div className="admin-toolbar">
        <h1>Overview</h1>
        <div className="seg" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className={r === days ? "is-active" : ""}
              aria-pressed={r === days}
              onClick={() => setDays(r)}
            >
              {r === 365 ? "12m" : `${r}d`}
            </button>
          ))}
        </div>
      </div>

      {totals.unverifiedPayments > 0 && (
        <p className="admin-notice">
          {totals.unverifiedPayments} payment notification
          {totals.unverifiedPayments === 1 ? "" : "s"} from UPay that were never verified.{" "}
          <Link to="/admin/payments">Review</Link>
        </p>
      )}

      <div className="tiles">
        <Tile label="Revenue" value={money(totals.revenueInRange)} note={rangeName} />
        <Tile label="Active members" value={count(totals.activeMembers)} note="right now" />
        <Tile
          label="New members"
          value={count(totals.newSubscriptions)}
          note={`${count(totals.cancellations)} cancelled, ${rangeName}`}
        />
        <Tile label="New accounts" value={count(totals.newUsers)} note={rangeName} />
        <Tile label="Quizzes finished" value={count(totals.quizzesCompleted)} note={rangeName} />
        <Tile label="Emails collected" value={count(totals.emailsCollected)} note={rangeName} />
        <Tile label="Revenue, all time" value={money(totals.revenueAllTime)} note={`${count(totals.usersAllTime)} accounts`} />
      </div>

      <div className="chart-grid-2">
        <BarChart
          title="Revenue by month"
          subtitle="Verified payments, Israel time"
          data={monthlyRevenue.map((m) => ({ label: m.month, value: m.agorot }))}
          format={money}
          xLabel={monthLabel}
          minStep={100}
        />
        <BarChart
          title="Visitors per day"
          subtitle={`Unique browsers, ${rangeName}`}
          data={daily.map((d) => ({ label: d.day, value: d.visitors }))}
          format={count}
          axisFormat={compactCount}
          xLabel={dayLabel}
        />
        <BarChart
          title="New accounts per day"
          subtitle={rangeName}
          data={daily.map((d) => ({ label: d.day, value: d.signups }))}
          format={count}
          axisFormat={compactCount}
          xLabel={dayLabel}
        />
        <Funnel funnel={funnel} />
      </div>
    </>
  );
}
