import { useEffect } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import Overview from "./Overview";
import Users from "./Users";
import UserDetail from "./UserDetail";
import Payments from "./Payments";
import "./admin.css";

export default function AdminApp() {
  const { loading, user, logout } = useAuth();
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = "Admin · IQSona";
    // The admin is English-only; undo RTL left behind by a Hebrew page.
    document.documentElement.setAttribute("lang", "en");
    document.documentElement.setAttribute("dir", "ltr");
    document.body.classList.remove("rtl");
  }, []);

  if (loading) return null;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname)}`} replace />;
  if (user.role !== "admin") {
    return (
      <main className="admin-denied">
        <h1>No access</h1>
        <p>{user.email} isn't an admin account.</p>
        <Link to="/">Back to the site</Link>
      </main>
    );
  }

  return (
    <div className="admin">
      <header className="admin-header">
        <div className="admin-wrap admin-header-inner">
          <Link to="/admin" className="admin-brand">
            <img src="/assets/logo.svg" alt="" width="24" height="24" />
            IQSona admin
          </Link>
          <nav className="admin-nav">
            <NavLink to="/admin" end>Overview</NavLink>
            <NavLink to="/admin/users">Users</NavLink>
            <NavLink to="/admin/payments">Payments</NavLink>
          </nav>
          <div className="admin-user">
            <Link to="/">View site</Link>
            <button type="button" onClick={logout}>Log out</button>
          </div>
        </div>
      </header>
      <main className="admin-wrap admin-main">
        <Routes>
          <Route index element={<Overview />} />
          <Route path="users" element={<Users />} />
          <Route path="users/:id" element={<UserDetail />} />
          <Route path="payments" element={<Payments />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
    </div>
  );
}
