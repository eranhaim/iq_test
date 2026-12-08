import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { dateTime, money } from "./format";

const FILTERS = [
  ["", "All"],
  ["paid", "Paid"],
  ["unverified", "Unverified"],
  ["pending", "Pending"],
  ["failed", "Failed"],
  ["rejected", "Rejected"],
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
        Payments the server has verified (paid, failed, or rejected because the amount,
        currency or checkout didn't match), from the payment provider's signed
        notifications and from renewal charges. Old UPay notifications that were never
        verified stay "unverified" and don't count as revenue or unlock access. Rows
        marked "refund needed" were paid twice or by someone who already had access.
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
                <th>Details</th>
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
                  <td>
                    {p.status}
                    {p.kind ? ` · ${p.kind}` : ""}
                    {p.failure_reason ? ` · ${p.failure_reason}` : ""}
                    {p.needs_refund ? " · refund needed" : ""}
                  </td>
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
