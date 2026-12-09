import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { MemberBadge } from "./Users";
import { date, dateTime, money } from "./format";

export default function UserDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api(`/admin/users/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id]);

  useEffect(load, [load]);

  const changeSubscription = async (body, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await api(`/admin/users/${id}/subscription`, { method: "POST", body });
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p className="admin-error">{error}</p>;
  if (!data) return <p className="admin-muted">Loading…</p>;
  const { user, subscription: sub, payments, attempts, events } = data;

  return (
    <>
      <p className="admin-back">
        <Link to="/admin/users">← All users</Link>
      </p>
      <div className="admin-toolbar">
        <h1 className="admin-email">{user.email}</h1>
        <MemberBadge isMember={sub?.is_member} status={sub?.status} />
      </div>

      <div className="detail-grid">
        <section className="panel">
          <h2>Account</h2>
          <dl className="kv">
            <dt>Joined</dt>
            <dd>{dateTime(user.created_at)}</dd>
            <dt>Last login</dt>
            <dd>{dateTime(user.last_login_at)}</dd>
            <dt>Language</dt>
            <dd>{user.lang || "—"}</dd>
            <dt>Role</dt>
            <dd>{user.role}</dd>
          </dl>
        </section>

        <section className="panel">
          <h2>Membership</h2>
          {sub ? (
            <dl className="kv">
              <dt>Status</dt>
              <dd>{sub.status}</dd>
              <dt>Access until</dt>
              <dd>{date(sub.current_period_end)}</dd>
              <dt>Next charge</dt>
              <dd>
                {sub.next_charge_at
                  ? `${date(sub.next_charge_at)} · ${money(sub.renewal_amount_minor)}`
                  : "none"}
              </dd>
              <dt>Cancelled</dt>
              <dd>
                {sub.canceled_at
                  ? `${date(sub.canceled_at)}${sub.cancel_at_period_end ? " (access to period end)" : ""}`
                  : "no"}
              </dd>
              <dt>Renewals</dt>
              <dd>
                {sub.renewal_count ?? 0}
                {sub.failed_attempts ? ` · ${sub.failed_attempts} failed attempt(s)` : ""}
              </dd>
              <dt>Started</dt>
              <dd>{date(sub.started_at)}</dd>
              <dt>Source</dt>
              <dd>{sub.provider}</dd>
            </dl>
          ) : (
            <p className="admin-muted">Never subscribed.</p>
          )}
          <div className="panel-actions">
            <button
              type="button"
              className="admin-btn"
              disabled={busy}
              onClick={() => changeSubscription({ action: "grant", days: 30 })}
            >
              Give 30 days free
            </button>
            {sub?.is_member && (
              <button
                type="button"
                className="admin-btn is-danger"
                disabled={busy}
                onClick={() =>
                  changeSubscription(
                    { action: "cancel" },
                    "End this user's access now? No further charges will be made. This does not refund anything.",
                  )
                }
              >
                End access now
              </button>
            )}
          </div>
        </section>
      </div>

      <section className="panel">
        <h2>Payments</h2>
        {payments.length ? (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Provider</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{dateTime(p.created_at)}</td>
                    <td className="num">{p.amount_agorot == null ? "—" : money(p.amount_agorot)}</td>
                    <td>{p.status}</td>
                    <td>{p.provider}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="admin-muted">No payments.</p>
        )}
      </section>

      <section className="panel">
        <h2>Quiz attempts</h2>
        {attempts.length ? (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">IQ</th>
                  <th className="num">Correct</th>
                  <th className="num">Time</th>
                  <th>Language</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id}>
                    <td>{dateTime(a.created_at)}</td>
                    <td className="num">{a.iq ?? "—"}</td>
                    <td className="num">
                      {a.correct} / {a.total}
                    </td>
                    <td className="num">
                      {a.duration_seconds == null
                        ? "—"
                        : `${Math.floor(a.duration_seconds / 60)}m ${a.duration_seconds % 60}s`}
                    </td>
                    <td>{a.lang || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="admin-muted">No quizzes yet.</p>
        )}
      </section>

      <section className="panel">
        <h2>Recent activity</h2>
        {events.length ? (
          <ul className="activity">
            {events.map((e, i) => (
              <li key={i}>
                <time>{dateTime(e.created_at)}</time>
                <span className="activity-name">{e.name.replace(/_/g, " ")}</span>
                {e.path && <code>{e.path}</code>}
                {e.country && <span className="admin-muted">{e.country}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="admin-muted">No activity recorded.</p>
        )}
      </section>
    </>
  );
}
