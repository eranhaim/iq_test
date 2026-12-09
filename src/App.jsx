import { Suspense, lazy, useEffect, useRef } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router-dom";
import {
  I18nProvider,
  SUPPORTED_LANGS,
  DEFAULT_LANG,
  prefixFor,
} from "./i18n/I18nProvider";
import { resolveLanguage } from "./i18n/negotiate";
import { getLocalLanguage } from "./i18n/preference";
import { useAuth } from "./auth/AuthProvider";
import { track } from "./api";
import Home from "./pages/Home";
import AssessmentPage from "./assessment/AssessmentPage";
import Login from "./pages/Login";
import Account from "./pages/Account";
import CheckoutReturn from "./pages/CheckoutReturn";
import NotFound from "./pages/NotFound";

// Admin code is only downloaded by people who open /admin.
const AdminApp = lazy(() => import("./admin/AdminApp"));
// The purchased report is only downloaded by people who open it.
const ReportPage = lazy(() => import("./assessment/ReportPage"));
// Premium training is only downloaded by people who open it.
const PremiumApp = lazy(() => import("./premium/PremiumApp"));

/**
 * Language detection on the page load's first URL (React Router gives that
 * entry the key "default"), when it has no language prefix: account
 * preference, then this browser's explicit choice, then the browser
 * languages decide. A URL with a prefix is itself a choice and is never
 * redirected, and neither is any later navigation.
 */
function useDetectedLanguage(hasPrefix, isFirstEntry) {
  const { loading, user } = useAuth();
  if (hasPrefix || !isFirstEntry) return { ready: true, lang: null };
  if (loading) return { ready: false, lang: null };
  const { lang } = resolveLanguage({
    account: user?.preferred_lang,
    local: getLocalLanguage(),
    browser: typeof navigator !== "undefined" ? navigator.languages : [],
  });
  return { ready: true, lang: lang === DEFAULT_LANG ? null : lang };
}

/** Picks the language from the URL (/he/..., /es/...; none = English) */
function LocaleShell() {
  const params = useParams();
  const { pathname, search, hash, key } = useLocation();
  const detected = useDetectedLanguage(!!params.lang, key === "default");
  const lang = params.lang ?? DEFAULT_LANG;
  if (!SUPPORTED_LANGS.includes(lang)) return <NotFound />;
  if (!detected.ready) return null;
  if (detected.lang) {
    return <Navigate replace to={`${prefixFor(detected.lang)}${pathname === "/" ? "" : pathname}${search}${hash}`} />;
  }
  return (
    <I18nProvider lang={lang}>
      <Outlet />
    </I18nProvider>
  );
}

/** Records a page_view for every public page the visitor opens. */
function PageViewTracker() {
  const { pathname } = useLocation();
  const last = useRef(null);
  useEffect(() => {
    if (pathname === last.current || pathname.startsWith("/admin")) return;
    last.current = pathname;
    track("page_view");
  }, [pathname]);
  return null;
}

const pages = (
  <>
    <Route index element={<Home />} />
    <Route path="quiz" element={<AssessmentPage />} />
    <Route
      path="results/:attemptId"
      element={
        <Suspense fallback={null}>
          <ReportPage />
        </Suspense>
      }
    />
    <Route path="login" element={<Login />} />
    <Route path="account" element={<Account />} />
    <Route path="checkout/return" element={<CheckoutReturn />} />
    <Route
      path="train/*"
      element={
        <Suspense fallback={null}>
          <PremiumApp />
        </Suspense>
      }
    />
  </>
);

export default function App() {
  return (
    <>
      <PageViewTracker />
      <Routes>
        <Route
          path="admin/*"
          element={
            <Suspense fallback={null}>
              <AdminApp />
            </Suspense>
          }
        />
        <Route element={<LocaleShell />}>{pages}</Route>
        <Route path=":lang" element={<LocaleShell />}>
          {pages}
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
