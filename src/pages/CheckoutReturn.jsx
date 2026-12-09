import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthProvider";
import { fill, useI18n } from "../i18n/I18nProvider";
import { formatDate } from "../billing/plan";
import LocaleLink from "../components/LocaleLink";
import SiteHeader from "../components/SiteHeader";

const POLL_MS = 2000;
const POLL_FOR_MS = 60_000;

/**
 * Where the payment provider sends the buyer back. The URL proves nothing:
 * this page only shows what the server has verified for this checkout, and
 * keeps asking for a minute while the provider's notification is on its way.
 */
export default function CheckoutReturn() {
  const { t, lang, prefix } = useI18n();
  const { refresh } = useAuth();
  const [params] = useSearchParams();
  const ref = params.get("ref") || "";
  const [state, setState] = useState({ phase: "loading" });

  useEffect(() => {
    document.title = t("title.payment", "Payment · IQSona");
  }, []);

  useEffect(() => {
    let live = true;
    let timer;
    const started = Date.now();
    const check = async () => {
      try {
        const status = await api(`/checkout/${encodeURIComponent(ref)}`);
        if (!live) return;
        if (status.status === "pending" && Date.now() - started < POLL_FOR_MS) {
          setState({ phase: "pending", status });
          timer = setTimeout(check, POLL_MS);
          return;
        }
        setState({ phase: status.status, status });
        if (status.status === "paid") refresh();
      } catch (err) {
        if (live) setState({ phase: err.status === 404 ? "not_found" : "error" });
      }
    };
    check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ref, refresh]);

  const { phase, status } = state;
  let body = null;

  if (phase === "paid") {
    const until = formatDate(status.accessUntil, lang);
    body = (
      <>
        <h1>{t("return.paid_title", "Payment confirmed")}</h1>
        <p className="auth-sub">
          {until
            ? fill(t("return.paid_until_r", "Your report is unlocked and premium is on until {date}."), { date: until })
            : t("return.paid_r", "Your report is unlocked.")}{" "}
          {fill(t("return.paid_email", "A confirmation was sent to {email}."), { email: status.email })}
        </p>
        {status.signedInAsBuyer ? (
          <LocaleLink to="/account" className="btn btn-primary auth-submit">
            {t("return.see_result", "See my result")}
          </LocaleLink>
        ) : (
          <>
            <p className="auth-sub">
              {t("return.login_needed", "To see your result, log in with the email you paid with. We'll send you a code.")}
            </p>
            <LocaleLink
              to={`/login?email=${encodeURIComponent(status.email)}&next=${encodeURIComponent(`${prefix}/account`)}`}
              className="btn btn-primary auth-submit"
            >
              {t("return.login", "Log in to see my result")}
            </LocaleLink>
          </>
        )}
      </>
    );
  } else if (phase === "failed") {
    body = (
      <>
        <h1>{t("return.failed_title", "Payment not completed")}</h1>
        <p className="auth-sub">
          {t("return.failed", "The payment did not go through and you were not charged. You can try again.")}
        </p>
        <LocaleLink to="/quiz" className="btn btn-primary auth-submit">
          {t("return.retry", "Back to checkout")}
        </LocaleLink>
      </>
    );
  } else if (phase === "pending") {
    body = (
      <>
        <h1>{t("return.pending_title", "Confirming your payment…")}</h1>
        <p className="auth-sub" role="status">
          {t("return.pending", "We are waiting for the payment provider to confirm. This usually takes a few seconds.")}
        </p>
        <p className="auth-sub">
          {t("return.pending_later", "If this takes longer, you'll get an email as soon as it's confirmed.")}
        </p>
      </>
    );
  } else if (phase === "not_found" || phase === "error") {
    body = (
      <>
        <h1>{t("return.unknown_title", "We couldn't find this payment")}</h1>
        <p className="auth-sub">
          {t("return.unknown", "Open this page in the browser you paid from, or log in to see your account.")}
        </p>
        <LocaleLink to="/account" className="btn btn-primary auth-submit">
          {t("return.account", "My account")}
        </LocaleLink>
      </>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="auth-page container">
        <div className="auth-card">{body}</div>
      </main>
    </>
  );
}
