import { useAuth } from "../auth/AuthProvider";
import { useI18n } from "../i18n/I18nProvider";
import LocaleLink from "../components/LocaleLink";

/**
 * Shown when playing needs premium. Says what premium is, keeps the user's
 * own history and purchased IQ result within reach, and never pushes a timer
 * or a discount.
 */
export default function Paywall() {
  const { t } = useI18n();
  const { subscription, latestResult } = useAuth();
  const lapsed = subscription && ["canceled", "expired", "past_due"].includes(subscription.state);
  return (
    <section className="tr-panel tr-paywall" aria-labelledby="paywall-title">
      <h1 id="paywall-title">
        {lapsed ? t("paywall.lapsedTitle", "Your premium access has ended") : t("paywall.title", "Training games are part of premium")}
      </h1>
      <p>
        {subscription?.state === "past_due"
          ? t("paywall.pastDue", "Your last payment didn't go through, so premium is paused. You can update or cancel it in your account.")
          : t("paywall.body_r", "Premium includes seven training games, a daily workout of three exercises and your personal progress history. The games measure how you do in each game; they aren't a measure of general ability.")}
      </p>
      {lapsed && (
        <p className="tr-muted">
          {latestResult
            ? t("paywall.keep_r", "Your purchased report and your training history stay available.")
            : t("paywall.keepHistory", "Your training history stays available.")}
        </p>
      )}
      <div className="tr-actions">
        {subscription ? (
          <LocaleLink to="/account" className="tr-btn tr-btn-primary">
            {t("billing.manage", "Manage subscription")}
          </LocaleLink>
        ) : (
          <LocaleLink to="/quiz" className="tr-btn tr-btn-primary">
            {t("account.take_test2", "Take the reasoning assessment")}
          </LocaleLink>
        )}
        <LocaleLink to="/train/progress" className="tr-btn tr-btn-ghost">
          {t("paywall.history", "My progress")}
        </LocaleLink>
      </div>
    </section>
  );
}
