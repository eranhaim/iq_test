import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { dateTime, money } from "./format";

const FILTERS = [
  ["", "All"],
  ["paid", "Paid"],
  ["unverified", "Unverified"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
];

export default function Payments() {
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api(`/admin/payments${status ? `?status=${status}` : ""}`)
      .then((d) => !cancelled && setRows(d.payments))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [status]);

  return (
    <>
      <div className="admin-toolbar">
        <h1>Payments</h1>
        <div className="seg" role="group" aria-label="Status">
          {FILTERS.map(([value, label]) => (
            <button
              key={label}
              type="button"
              className={value === status ? "is-active" : ""}
              aria-pressed={value === status}
              onClick={() => setStatus(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="admin-muted">
        Every notification UPay sends is stored here. Until the UPay integration can
        verify them, they stay "unverified" and don't count as revenue or unlock access.
      </p>

      {error && <p className="admin-error">{error}</p>}
      {rows && (
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Received</th>
                <th>User</th>
                <th className="num">Amount</th>
                <th>Status</th>
                <th>Data UPay sent</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{dateTime(p.created_at)}</td>
                  <td>
                    {p.user_id ? (
                      <Link to={`/admin/users/${p.user_id}`}>{p.email}</Link>
                    ) : (
                      <span className="admin-muted">not matched</span>
                    )}
                  </td>
                  <td className="num">{p.amount_agorot == null ? "—" : money(p.amount_agorot)}</td>
                  <td>{p.status}</td>
                  <td>
                    <details>
                      <summary>Show</summary>
                      <pre className="raw">{JSON.stringify(p.raw, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="admin-muted">No payments yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
