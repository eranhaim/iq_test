import { useI18n } from "../i18n/I18nProvider";
import { useAuth } from "../auth/AuthProvider";
import LocaleLink from "./LocaleLink";

export default function SiteHeader() {
  const { t } = useI18n();
  const { user, isMember } = useAuth();

  return (
    <header className="site-header">
      <div className="container nav-wrap">
        <LocaleLink to="/" className="brand" aria-label="Home">
          <img
            className="brand-logo"
            src="/assets/logo.svg"
            alt=""
            width="28"
            height="28"
          />{" "}
          <span className="brand-text">IQSona</span>
        </LocaleLink>
        <nav className="main-nav" aria-label="Primary navigation">
          <a href="#how-it-works">{t("nav.how", "How it works")}</a>
          <a href="#pricing">{t("nav.pricing", "Pricing")}</a>
        </nav>
        <div className="nav-actions">
          {isMember && (
            <LocaleLink to="/train" className="link-btn">
              {t("nav.training", "Training")}
            </LocaleLink>
          )}
          {user ? (
            <LocaleLink to="/account" className="link-btn">
              {t("nav.account", "My account")}
            </LocaleLink>
          ) : (
            <LocaleLink to="/login" className="link-btn">
              {t("nav.login", "Log in")}
            </LocaleLink>
          )}
          <LocaleLink to="/quiz" className="btn btn-primary">
            {t("nav.start_r", "Start assessment")}
          </LocaleLink>
        </div>
      </div>
    </header>
  );
}
