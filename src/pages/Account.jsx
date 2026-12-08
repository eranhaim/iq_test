import { useEffect } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { fill, useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";
import SiteHeader from "../components/SiteHeader";

export default function Account() {
  const { t, lang, prefix } = useI18n();
  const { loading, user, subscription, isMember, latestResult, logout } = useAuth();
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
  const backFromCheckout = params.has("checkout");

  useEffect(() => {
    document.title = "My account · yourIQ";
  }, []);

  if (loading) return null;
  if (!user) {
    return (
      <Navigate to={`${prefix}/login?next=${encodeURIComponent(pathname + search)}`} replace />
    );
  }

  const until = subscription?.current_period_end
    ? new Date(subscription.current_period_end).toLocaleDateString(lang)
    : null;

  return (
    <>
      <SiteHeader />
      <main className="auth-page container">
        <div className="auth-card">
          <h1>{t("account.title", "My account")}</h1>

          {backFromCheckout && !isMember && (
            <p className="account-notice">
              {t(
                "account.checkout_pending",
                "Thanks for your payment! We're confirming it now. Your results unlock as soon as it's confirmed.",
              )}
            </p>
          )}

          {isMember && latestResult && (
            <div className="account-score">
              <span>{t("account.your_iq", "Your IQ score")}</span>
              <strong>{latestResult.iq}</strong>
            </div>
          )}

          <dl className="account-list">
            <div>
              <dt>{t("account.email", "Email")}</dt>
              <dd dir="ltr">{user.email}</dd>
            </div>
            <div>
              <dt>{t("account.membership", "Membership")}</dt>
              <dd>
                {isMember
                  ? until
                    ? fill(t("account.member_until", "Active until {date}"), { date: until })
                    : t("account.member_active", "Active")
                  : t("account.not_member", "No active membership")}
              </dd>
            </div>
          </dl>

          {!isMember && (
            <LocaleLink to="/#pricing" className="btn btn-primary auth-submit">
              {t("account.join", "See membership")}
            </LocaleLink>
          )}

          <div className="auth-links">
            {user.role === "admin" && (
              <Link to="/admin" className="auth-link">
                {t("account.admin", "Admin panel")}
              </Link>
            )}
            <button type="button" className="auth-link" onClick={logout}>
              {t("account.logout", "Log out")}
            </button>
          </div>
        </div>
      </main>
    </>
  );
}
