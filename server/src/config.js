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

  // Public URLs, used to build UPay's return and notification URLs.
  siteUrl: process.env.SITE_URL || "https://iqsona.com",
  apiPublicUrl: process.env.API_PUBLIC_URL || "https://api.iqsona.com",

  // Checkout. The first charge is what the "Pay" button sends to UPay; the
  // renewal is only shown on the site until UPay recurring billing is set up.
  upayMerchantEmail: process.env.UPAY_MERCHANT_EMAIL || "",
  upayIpnKey: process.env.UPAY_IPN_KEY || "",
  upayLive: process.env.UPAY_LIVE !== "0",
  checkoutAmountCents: Number(process.env.CHECKOUT_AMOUNT_CENTS || 100),
  checkoutCurrency: process.env.CHECKOUT_CURRENCY || "USD",
};

if (isProd && !config.resendApiKey) {
  throw new Error("RESEND_API_KEY is required in production");
}
