import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthProvider";
import { fill, useI18n } from "../i18n/I18nProvider";
import { formatDate, formatMoney } from "../billing/plan";
import LocaleLink from "../components/LocaleLink";
import SiteHeader from "../components/SiteHeader";

/** One line describing the membership, from the server's subscription state. */
function membershipText(sub, t, lang) {
  const until = formatDate(sub?.currentPeriodEnd, lang);
  const next = formatDate(sub?.nextChargeAt, lang);
  const amount = sub?.nextChargeMinor ? formatMoney(sub.nextChargeMinor, sub.currency, lang) : "";
  switch (sub?.state) {
    case "trialing":
      return next
        ? fill(t("account.state_trialing", "Introductory premium until {until}. Then {amount} on {next} and monthly after that."), { until, next, amount })
        : fill(t("account.member_until", "Active until {date}"), { date: until });
    case "active":
      return next
        ? fill(t("account.state_active", "Premium is active. Renews on {next} for {amount}."), { next, amount })
        : until
          ? fill(t("account.member_until", "Active until {date}"), { date: until })
          : t("account.member_active", "Active");
    case "canceling":
      return fill(t("account.state_canceling", "Cancelled. Premium stays on until {until}. You won't be charged again."), { until });
    case "past_due":
      return next
        ? fill(t("account.state_past_due", "Your last payment failed, so premium is paused. We'll try again on {next}."), { next })
        : t("account.state_past_due_final", "Your last payment failed, so premium is paused.");
    case "canceled":
      return t("account.state_canceled", "Cancelled. No further charges.");
    case "expired":
      return t("account.state_expired", "Ended. No further charges.");
    default:
      return t("account.not_member", "No active membership");
  }
}

function CancelMembership({ sub, onCanceled }) {
  const { t, lang } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const until = formatDate(sub.currentPeriodEnd, lang);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/me/subscription/cancel", { method: "POST" });
      await onCanceled();
    } catch {
      setError(t("account.cancel_error", "We couldn't cancel right now. Please try again."));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  if (!confirming) {
    return (
      <button type="button" className="account-cancel-btn" onClick={() => setConfirming(true)}>
        {t("account.cancel", "Cancel membership")}
      </button>
    );
  }
  return (
    <div className="account-confirm" role="alertdialog" aria-labelledby="cancel-title">
      <h2 id="cancel-title">{t("account.cancel_confirm_title", "Cancel your membership?")}</h2>
      <p>
        {sub.state === "past_due"
          ? t("account.cancel_confirm_past_due", "You won't be charged again, and the failed payment won't be retried.")
          : fill(
              t("account.cancel_confirm_r", "You won't be charged again. Premium stays on until {until}, and your purchased report stays yours."),
              { until },
            )}
      </p>
      <div className="account-confirm-actions">
        <button type="button" className="btn btn-primary" onClick={cancel} disabled={busy}>
          {t("account.cancel_yes", "Yes, cancel")}
        </button>
        <button type="button" className="auth-link" onClick={() => setConfirming(false)} disabled={busy}>
          {t("account.cancel_no", "Keep my membership")}
        </button>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </div>
  );
}

function PaymentHistory({ payments }) {
  const { t, lang } = useI18n();
  if (!payments?.length) return null;
  const kinds = {
    initial: t("account.pay_initial_r", "Assessment result + introductory premium"),
    renewal: t("account.pay_renewal", "Monthly premium"),
  };
  const statuses = {
    paid: t("account.pay_paid", "Paid"),
    failed: t("account.pay_failed", "Failed"),
    refunded: t("account.pay_refunded", "Refunded"),
  };
  return (
    <section className="account-section">
      <h2>{t("account.payments", "Payment history")}</h2>
      <table className="account-payments">
        <thead>
          <tr>
            <th>{t("account.pay_date", "Date")}</th>
            <th>{t("account.pay_item", "Item")}</th>
            <th>{t("account.pay_amount", "Amount")}</th>
            <th>{t("account.pay_status", "Status")}</th>
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id}>
              <td>{formatDate(p.created_at, lang)}</td>
              <td>{kinds[p.kind] || p.kind}</td>
              <td dir="ltr">{formatMoney(p.amount_minor, p.currency, lang)}</td>
              <td>{statuses[p.status] || p.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function Account() {
  const { t, lang, prefix } = useI18n();
  const { loading, user, subscription, isMember, latestResult, logout, refresh } = useAuth();
  const { pathname, search } = useLocation();
  const [payments, setPayments] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    document.title = t("title.account", "My account · IQSona");
  }, [t]);

  useEffect(() => {
    if (!user) return;
    api("/me/payments")
      .then((res) => setPayments(res.payments))
      .catch(() => setPayments([]));
  }, [user]);

  if (loading) return null;
  if (!user) {
    return (
      <Navigate to={`${prefix}/login?next=${encodeURIComponent(pathname + search)}`} replace />
    );
  }

  const canCancel =
    subscription?.nextChargeAt && ["trialing", "active", "past_due"].includes(subscription.state);

  const onCanceled = async () => {
    await refresh();
    setNotice(t("account.canceled_notice", "Your membership is cancelled. We've emailed you a confirmation."));
  };

  return (
    <>
      <SiteHeader />
      <main className="auth-page container">
        <div className="auth-card account-card">
          <h1>{t("account.title", "My account")}</h1>

          {notice && (
            <p className="account-notice" role="status">
              {notice}
            </p>
          )}

          {latestResult?.kind === "reasoning" ? (
            <div className="account-score">
              <span>{t("account.your_report", "Your reasoning assessment")}</span>
              <strong>
                {fill(t("account.report_score", "{correct} of {total}"), { correct: latestResult.correct, total: latestResult.total })}
              </strong>
              <small>
                {fill(t("account.report_detail", "questions correct · {date}"), { date: formatDate(latestResult.created_at, lang) })}
              </small>
              <LocaleLink to={`/results/${latestResult.id}`} className="btn btn-primary">
                {t("account.view_report", "View full report")}
              </LocaleLink>
            </div>
          ) : latestResult ? (
            <div className="account-score">
              <span>{t("account.your_iq", "Your IQ score")}</span>
              <strong>{latestResult.iq}</strong>
              <small>
                {fill(t("account.score_detail", "{correct} of {total} correct · {date}"), {
                  correct: latestResult.correct,
                  total: latestResult.total,
                  date: formatDate(latestResult.created_at, lang),
                })}
              </small>
              <small>{t("account.legacy_note", "From the earlier version of the test.")}</small>
            </div>
          ) : (
            <LocaleLink to="/quiz" className="btn btn-primary auth-submit">
              {t("account.take_test2", "Take the reasoning assessment")}
            </LocaleLink>
          )}

          <dl className="account-list">
            <div>
              <dt>{t("account.email", "Email")}</dt>
              <dd dir="ltr">{user.email}</dd>
            </div>
            <div>
              <dt>{t("account.membership", "Membership")}</dt>
              <dd>{membershipText(subscription, t, lang)}</dd>
            </div>
          </dl>

          {isMember ? (
            <LocaleLink to="/train" className="btn btn-primary auth-submit">
              {t("account.training", "Go to training")}
            </LocaleLink>
          ) : (
            <LocaleLink to="/train/progress" className="auth-link">
              {t("account.history", "My training history")}
            </LocaleLink>
          )}

          {canCancel && <CancelMembership sub={subscription} onCanceled={onCanceled} />}

          <PaymentHistory payments={payments} />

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
