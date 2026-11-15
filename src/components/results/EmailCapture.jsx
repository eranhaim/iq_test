import { useState } from "react";
import { api } from "../../api";
import { useI18n } from "../../i18n/I18nProvider";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailCapture({ initialEmail = "", getAttemptId, onDone }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError(t("login.err_email", "Please enter a valid email address."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const attemptId = await getAttemptId();
      await api(`/me/quiz-attempts/${attemptId}/email`, {
        method: "POST",
        body: { email: value },
      });
      onDone(value);
    } catch (err) {
      setError(
        err.code === "invalid_email"
          ? t("login.err_email", "Please enter a valid email address.")
          : t("login.err_generic", "Something went wrong. Please try again."),
      );
      setBusy(false);
    }
  };

  return (
    <section className="pq-wrap pq-email">
      <h1>
        {t("post.email.title_a", "Where should we send")}{" "}
        <span className="pq-hl">{t("post.email.title_hl", "your IQ certificate")}</span>
        {t("post.email.title_b", "?")}
      </h1>
      <p className="pq-email-sub">
        {t(
          "post.email.subtitle",
          "Enter your email to unlock your full IQ analysis and personal cognitive profile.",
        )}
      </p>
      <form onSubmit={submit} noValidate className="pq-email-form">
        <label className="pq-field">
          <span>{t("login.email_label", "Email")}</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            dir="ltr"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="primary-btn pq-continue" disabled={busy}>
          {t("quiz.continue", "Continue")}
        </button>
      </form>
      <p className="pq-fine">
        {t("post.email.privacy", "We keep your personal information confidential.")}
      </p>
    </section>
  );
}
