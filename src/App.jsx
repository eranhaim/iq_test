import { Suspense, lazy, useEffect, useRef } from "react";
import { Outlet, Route, Routes, useLocation, useParams } from "react-router-dom";
import {
  I18nProvider,
  SUPPORTED_LANGS,
  DEFAULT_LANG,
} from "./i18n/I18nProvider";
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

/** Picks the language from the URL (/he/..., /es/...; none = English) */
function LocaleShell() {
  const { lang = DEFAULT_LANG } = useParams();
  if (!SUPPORTED_LANGS.includes(lang)) return <NotFound />;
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
