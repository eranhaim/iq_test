import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthProvider";
import { fill, useI18n } from "../i18n/I18nProvider";
import SiteHeader from "../components/SiteHeader";

const ERRORS = {
  invalid_email: ["login.err_email", "Please enter a valid email address."],
  invalid_code: ["login.err_code", "That code is incorrect or has expired."],
  too_many_attempts: ["login.err_attempts", "Too many wrong attempts. Request a new code."],
  rate_limited: ["login.err_rate", "Too many requests. Please try again later."],
};

/** Only same-site paths are allowed as a post-login destination. */
const safeNext = (value) =>
  value && value.startsWith("/") && !value.startsWith("//") ? value : null;

export default function Login() {
  const { t, lang, prefix } = useI18n();
  const { user, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next")) || `${prefix}/account`;

  const [step, setStep] = useState("email");
  // Prefilled after a payment, so the buyer logs in with the email they paid with.
  const [email, setEmail] = useState(() => params.get("email") || "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    document.title = t("title.login", "Log in · IQSona");
  }, [t]);

  useEffect(() => {
    if (!loading && user) navigate(next, { replace: true });
  }, [loading, user, next, navigate]);

  const showError = (err) => {
    const [key, fallback] = ERRORS[err.code] || [
      "login.err_generic",
      "Something went wrong. Please try again.",
    ];
    setError(t(key, fallback));
  };

  const sendCode = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/request-code", { method: "POST", body: { email, lang } });
      setCode("");
      setStep("code");
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/verify", { method: "POST", body: { email, code, lang } });
      await refresh();
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  return (
    <>
      <SiteHeader />
      <main className="auth-page container">
        <div className="auth-card">
          {step === "email" ? (
            <form onSubmit={sendCode} noValidate>
              <h1>{t("login.title", "Log in or create an account")}</h1>
              <p className="auth-sub">
                {t("login.subtitle", "Enter your email and we'll send you a 6-digit code.")}
              </p>
              <label className="auth-label" htmlFor="login-email">
                {t("login.email_label", "Email")}
              </label>
              <input
                id="login-email"
                className="auth-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                dir="ltr"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button className="btn btn-primary auth-submit" disabled={busy || !email}>
                {t("login.send_code", "Send code")}
              </button>
            </form>
          ) : (
            <form onSubmit={verify} noValidate>
              <h1>{t("login.code_title", "Check your email")}</h1>
              <p className="auth-sub">
                {fill(t("login.code_sent", "We sent a 6-digit code to {email}."), {
                  email,
                })}
              </p>
              <label className="auth-label" htmlFor="login-code">
                {t("login.code_label", "Code")}
              </label>
              <input
                id="login-code"
                className="auth-input auth-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                maxLength={6}
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button
                className="btn btn-primary auth-submit"
                disabled={busy || code.length !== 6}
              >
                {t("login.verify", "Log in")}
              </button>
              <div className="auth-links">
                <button type="button" className="auth-link" onClick={sendCode} disabled={busy}>
                  {t("login.resend", "Send a new code")}
                </button>
                <button
                  type="button"
                  className="auth-link"
                  onClick={() => {
                    setStep("email");
                    setError(null);
                  }}
                >
                  {t("login.change_email", "Use a different email")}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </>
  );
}
