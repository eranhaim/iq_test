import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { SUPPORTED_LANGS, prefixFor, useI18n } from "../i18n/I18nProvider";
import { resolveLanguage } from "../i18n/negotiate";
import { getLocalLanguage, saveAccountLanguage, setLocalLanguage } from "../i18n/preference";

const LABELS = {
  en: "English",
  es: "Español",
  he: "עברית",
  it: "Italiano",
  ru: "Русский",
};
const AUTO = "auto";

/**
 * Language menu. Choosing a language saves it as an explicit choice in this
 * browser and, when signed in, on the account. "Browser language" clears both.
 */
export default function LanguageSwitcher() {
  const { lang, t } = useI18n();
  const { user } = useAuth();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const explicit = user?.preferred_lang || getLocalLanguage();

  function go(next) {
    const segments = pathname.split("/").filter(Boolean);
    const rest = SUPPORTED_LANGS.includes(segments[0]) ? segments.slice(1) : segments;
    navigate(`${prefixFor(next)}/${rest.join("/")}`.replace(/\/$/, "") + search + hash || "/");
  }

  function change(event) {
    const value = event.target.value;
    if (value === AUTO) {
      setLocalLanguage(null);
      if (user) saveAccountLanguage(null);
      go(resolveLanguage({ browser: navigator.languages }).lang);
      return;
    }
    setLocalLanguage(value);
    if (user) saveAccountLanguage(value);
    go(value);
  }

  return (
    <label className="language-wrap" htmlFor="language-switcher">
      <span className="sr-only">{t("footer.languageLabel", "Language")}</span>
      <select id="language-switcher" className="language-button" value={lang} onChange={change}>
        {SUPPORTED_LANGS.map((code) => (
          <option key={code} value={code} lang={code}>
            {LABELS[code]}
          </option>
        ))}
        <option value={AUTO}>
          {explicit ? t("lang.useBrowser", "Use my browser's language") : t("lang.usingBrowser", "Browser language (current)")}
        </option>
      </select>
    </label>
  );
}
