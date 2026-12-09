import { useEffect } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { useI18n } from "../i18n/I18nProvider";
import LanguageSwitcher from "../components/LanguageSwitcher";
import LocaleLink from "../components/LocaleLink";
import GameScreen from "./GameScreen";
import { Article, Learn } from "./Learn";
import { GameDetail, Library } from "./Library";
import Paywall from "./Paywall";
import Progress from "./Progress";
import Today from "./Today";
import "./premium.css";

const ICONS = {
  today: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  games: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  progress: "M4 20V10h3v10zM10.5 20V4h3v16zM17 20v-7h3v7z",
  learn: "M4 5h7a2 2 0 012 2v13a2 2 0 00-2-2H4zM20 5h-5a2 2 0 00-2 2v13a2 2 0 012-2h5z",
};

function NavIcon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function TrainNav() {
  const { t, prefix } = useI18n();
  const items = [
    ["today", "", t("nav.today", "Today")],
    ["games", "/games", t("nav.games", "Games")],
    ["progress", "/progress", t("nav.progress", "Progress")],
    ["learn", "/learn", t("nav.learn", "Learn")],
  ];
  return (
    <nav className="tr-nav" aria-label={t("nav.training", "Training")}>
      {items.map(([icon, path, label]) => (
        <NavLink key={icon} to={`${prefix}/train${path}`} end={!path} className="tr-nav-link">
          <NavIcon name={icon} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** Playing needs premium (the server checks it too); progress and articles need only an account. */
function MembersOnly({ children }) {
  const { isMember } = useAuth();
  return isMember ? children : <Paywall />;
}

export default function PremiumApp() {
  const { t, prefix } = useI18n();
  const { loading, user } = useAuth();
  const { pathname, search } = useLocation();
  const playing = pathname.includes("/train/play/");

  useEffect(() => {
    document.title = `${t("nav.training", "Training")} · IQSona`;
  }, [t]);

  if (loading) return null;
  if (!user) return <Navigate to={`${prefix}/login?next=${encodeURIComponent(pathname + search)}`} replace />;

  return (
    <div className={`tr-app${playing ? " is-playing" : ""}`}>
      <header className="tr-top">
        <LocaleLink to="/" className="tr-brand" aria-label={t("nav.home", "Home")}>
          <img src="/assets/logo.svg" alt="" width="26" height="26" />
          <span>IQSona</span>
        </LocaleLink>
        <div className="tr-top-actions">
          <LanguageSwitcher />
          <LocaleLink to="/account" className="tr-account">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
            <span>{t("nav.account", "My account")}</span>
          </LocaleLink>
        </div>
      </header>
      {!playing && <TrainNav />}
      <main className="tr-main" id="main">
        <Routes>
          <Route index element={<MembersOnly><Today /></MembersOnly>} />
          <Route path="games" element={<Library />} />
          <Route path="games/:game" element={<GameDetail />} />
          <Route path="play/:game" element={<MembersOnly><GameScreen /></MembersOnly>} />
          <Route path="progress" element={<Progress />} />
          <Route path="learn" element={<Learn />} />
          <Route path="learn/:id" element={<Article />} />
          <Route path="*" element={<Navigate to={`${prefix}/train`} replace />} />
        </Routes>
      </main>
    </div>
  );
}
