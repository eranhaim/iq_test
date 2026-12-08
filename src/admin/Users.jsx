import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { count, date, money } from "./format";

const PAGE = 50;

export function MemberBadge({ isMember, status }) {
  if (isMember) return <span className="badge is-good">Member</span>;
  if (status) return <span className="badge">{status === "canceled" ? "Cancelled" : status}</span>;
  return <span className="badge is-muted">Free</span>;
}

export default function Users() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  // Wait for typing to pause before searching.
  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(query.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ q: search, limit: PAGE, offset });
    api(`/admin/users?${params}`)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [search, offset]);

  return (
    <>
      <div className="admin-toolbar">
        <h1>Users {data && <small>{count(data.total)}</small>}</h1>
        <input
          className="admin-search"
          type="search"
          placeholder="Search by email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error && <p className="admin-error">{error}</p>}
      {data && (
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Membership</th>
                <th className="num">Paid</th>
                <th className="num">Quizzes</th>
                <th>Joined</th>
                <th>Last login</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={`/admin/users/${u.id}`}>{u.email}</Link>
                    {u.role === "admin" && <span className="badge is-muted">admin</span>}
                  </td>
                  <td>
                    <MemberBadge isMember={u.is_member} status={u.sub_status} />
                  </td>
                  <td className="num">{money(u.paid_agorot)}</td>
                  <td className="num">{count(u.attempts)}</td>
                  <td>{date(u.created_at)}</td>
                  <td>{date(u.last_login_at)}</td>
                </tr>
              ))}
              {data.users.length === 0 && (
                <tr>
                  <td colSpan={6} className="admin-muted">No users found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > PAGE && (
        <div className="pager">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>
            Previous
          </button>
          <span>
            {offset + 1}–{Math.min(offset + PAGE, data.total)} of {count(data.total)}
          </span>
          <button
            type="button"
            disabled={offset + PAGE >= data.total}
            onClick={() => setOffset(offset + PAGE)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
