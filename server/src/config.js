function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var ${name}`);
  return value;
}

const isProd = process.env.NODE_ENV === "production";

export const config = {
  isProd,
  port: Number(process.env.PORT || 3000),
  databaseUrl: required("DATABASE_URL"),
  // Used to hash login codes. Must be long and random in production.
  secret: isProd ? required("APP_SECRET") : process.env.APP_SECRET || "dev-secret",
  // Comma-separated. These accounts get the admin role when they sign in.
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  // Without a Resend key, login codes are printed to the server log (dev only).
  resendApiKey: process.env.RESEND_API_KEY || "",
  emailFrom: process.env.EMAIL_FROM || "IQSona <login@iqsona.com>",
  // The Cloudflare Worker sends this so the API can trust its client-IP header.
  proxySecret: process.env.PROXY_SECRET || "",

  // Public URLs, used to build payment return and notification URLs. Outside
  // production they default to the local Vite site, never to the live one.
  siteUrl: process.env.SITE_URL || (isProd ? "https://iqsona.com" : "http://localhost:8000"),
  apiPublicUrl:
    process.env.API_PUBLIC_URL || (isProd ? "https://api.iqsona.com" : "http://localhost:8000"),

  // Which PaymentProvider handles checkouts (see src/payments/). "mock" is a
  // local stand-in and is refused in production; no real provider is wired
  // up yet, so production checkout answers 503 until one is.
  paymentProvider: process.env.PAYMENT_PROVIDER ?? (isProd ? "" : "mock"),
  mockProviderSecret:
    process.env.MOCK_PROVIDER_SECRET || (isProd ? "" : "mock-provider-dev-secret"),
  // How often the billing job (reminders, renewals, period ends) runs.
  billingIntervalMs: Number(process.env.BILLING_INTERVAL_MS || 5 * 60 * 1000),
  // DEV_TOOLS=1 adds /api/dev/* (move the clock, run billing, read the email
  // outbox). Never available in production.
  devTools: !isProd && process.env.DEV_TOOLS === "1",

  // Directory with the private assessment content (see src/assessment/content.js
  // and docs/assessment.md). Required in production; without it the
  // assessment answers 503 assessment_unavailable.
  assessmentContentDir: process.env.ASSESSMENT_CONTENT_DIR || "",
  // LEGACY_QUIZ=1 re-enables POST /api/me/quiz-attempts (the retired
  // 40-question quiz). Off by default; kept only as a rollback path.
  legacyQuiz: process.env.LEGACY_QUIZ === "1",

  // Tranzila (src/payments/tranzila.js, docs/payments-tranzila.md). The
  // provider is available only when terminal, app key and secret are all set.
  tranzila: {
    terminal: process.env.TRANZILA_TERMINAL || "",
    // Terminal for server-side token charges, if Tranzila gives a separate one.
    tokenTerminal: process.env.TRANZILA_TOKEN_TERMINAL || "",
    appKey: process.env.TRANZILA_APP_KEY || "",
    secret: process.env.TRANZILA_SECRET || "",
    apiBase: process.env.TRANZILA_API_BASE || "https://api.tranzila.com",
    directBase: process.env.TRANZILA_DIRECT_BASE || "https://directng.tranzila.com",
    // Where Tranzila sends the buyer and its notifications back (this API).
    callbackBase:
      process.env.API_PUBLIC_URL || (isProd ? "https://api.iqsona.com" : "http://localhost:8000"),
  },

  // Legacy UPay notification logger (routes/upay.js). It stores notifications
  // as unverified and grants nothing.
  upayIpnKey: process.env.UPAY_IPN_KEY || "",
};

if (isProd && !config.resendApiKey) {
  throw new Error("RESEND_API_KEY is required in production");
}
if (isProd && !config.assessmentContentDir) {
  throw new Error("ASSESSMENT_CONTENT_DIR is required in production (private assessment content)");
}
if (
  config.paymentProvider === "tranzila" &&
  (!config.tranzila.terminal || !config.tranzila.appKey || !config.tranzila.secret)
) {
  if (isProd) throw new Error("PAYMENT_PROVIDER=tranzila needs TRANZILA_TERMINAL, TRANZILA_APP_KEY and TRANZILA_SECRET");
}
if (isProd && config.paymentProvider.startsWith("mock")) {
  throw new Error("Mock payment providers are not allowed in production");
}
