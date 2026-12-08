/**
 * Mock payment provider for local development and tests. Never used in
 * production (config refuses it).
 *
 * It behaves like a hosted-payment-page provider:
 *  - createCheckoutSession returns a URL of a "hosted" page served by this API
 *    (GET /api/payments/mock/checkout). The page asks for no card details; it
 *    offers buttons to simulate a successful or a declined payment.
 *  - Completing the page sends a signed notification (HMAC-SHA256 with
 *    MOCK_PROVIDER_SECRET), processed exactly like a real provider's would be,
 *    then sends the browser back to the site's return URL.
 *  - The saved payment-method token decides how renewals go:
 *      mocktok_ok_*   renewals succeed
 *      mocktok_fail_* renewals are declined
 *    Tests can override a token's outcome with mockControls.
 *  - Renewal charges are idempotent per idempotencyKey, like a real provider.
 */
import crypto from "node:crypto";
import { config } from "../config.js";
import { InvalidNotification } from "./errors.js";

const SESSION_TTL_MS = 60 * 60 * 1000;

const hmac = (value) =>
  crypto.createHmac("sha256", config.mockProviderSecret).update(value).digest("base64url");

const safeEqual = (a, b) =>
  typeof a === "string" &&
  a.length === b.length &&
  crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Signed, self-contained session token: base64url(json).signature */
function signSession(data) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${body}.${hmac(`session:${body}`)}`;
}

export function readSession(token) {
  if (typeof token !== "string" || token.length > 4000) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature || !safeEqual(signature, hmac(`session:${body}`))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

/** Builds the signed HTTP request a provider would send to notifyUrl. */
export function signedNotification(event) {
  const rawBody = JSON.stringify(event);
  return { rawBody, headers: { "x-mock-signature": hmac(`notify:${rawBody}`) } };
}

const tokenOverrides = new Map();
const chargeResults = new Map();

/** Test and dev controls. */
export const mockControls = {
  /** Make renewals for this token succeed ("ok"), fail ("fail") or throw ("error"). */
  setTokenOutcome: (token, outcome) => tokenOverrides.set(token, outcome),
  /** How many renewal charges the mock has actually performed. */
  chargeCount: () => chargeResults.size,
  reset() {
    tokenOverrides.clear();
    chargeResults.clear();
  },
};

export const newToken = (renewals = "ok") =>
  `mocktok_${renewals === "ok" ? "ok" : "fail"}_${crypto.randomBytes(9).toString("base64url")}`;

export const mockProvider = {
  name: "mock",

  createCheckoutSession({ ref, amountMinor, currency, description, customerEmail, lang, returnUrl, notifyUrl }) {
    const session = signSession({
      ref,
      amountMinor,
      currency,
      description,
      customerEmail,
      lang,
      returnUrl,
      notifyUrl,
      exp: Date.now() + SESSION_TTL_MS,
    });
    return {
      redirect: {
        url: `/api/payments/mock/checkout?session=${encodeURIComponent(session)}`,
        method: "GET",
      },
    };
  },

  parseNotification({ rawBody, headers }) {
    const signature = headers["x-mock-signature"];
    if (!safeEqual(signature, hmac(`notify:${rawBody}`))) {
      throw new InvalidNotification("bad signature");
    }
    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new InvalidNotification("bad json");
    }
    const ok =
      (event.type === "payment_succeeded" || event.type === "payment_failed") &&
      typeof event.providerTxnId === "string" &&
      typeof event.ref === "string" &&
      Number.isInteger(event.amountMinor) &&
      typeof event.currency === "string";
    if (!ok) throw new InvalidNotification("bad fields");
    return {
      type: event.type,
      providerTxnId: event.providerTxnId,
      ref: event.ref,
      amountMinor: event.amountMinor,
      currency: event.currency,
      paymentMethodToken: typeof event.paymentMethodToken === "string" ? event.paymentMethodToken : null,
      failureReason: typeof event.failureReason === "string" ? event.failureReason : null,
    };
  },

  async chargeSavedPaymentMethod({ token, amountMinor, currency, idempotencyKey }) {
    if (chargeResults.has(idempotencyKey)) return chargeResults.get(idempotencyKey);
    const outcome =
      tokenOverrides.get(token) ??
      (token?.startsWith("mocktok_ok_") ? "ok" : token?.startsWith("mocktok_fail_") ? "fail" : "fail");
    if (outcome === "error") throw new Error("mock provider unreachable");
    const providerTxnId = `mock_txn_${crypto.createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 20)}`;
    const result =
      outcome === "ok"
        ? { ok: true, providerTxnId, amountMinor, currency }
        : { ok: false, providerTxnId, failureReason: "card_declined" };
    chargeResults.set(idempotencyKey, result);
    return result;
  },
};

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The mock "hosted payment page". No card fields: it only simulates outcomes. */
export function renderCheckoutPage(sessionToken, session) {
  const amount = `${(session.amountMinor / 100).toFixed(2)} ${escapeHtml(session.currency)}`;
  const t = escapeHtml(sessionToken);
  const button = (outcome, label, style) =>
    `<button name="outcome" value="${outcome}" style="${style}">${label}</button>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Mock payment (test mode)</title>
<style>
body{margin:0;font-family:Inter,Segoe UI,sans-serif;background:#f1f5f9;color:#0f172a;display:grid;place-items:center;min-height:100vh}
main{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:28px;width:min(420px,calc(100% - 32px));box-shadow:0 12px 28px rgba(15,23,42,.08)}
.tag{display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:4px 10px;font-size:.8rem;font-weight:600}
h1{font-size:1.3rem;margin:14px 0 4px} p{color:#475569;margin:6px 0} .amount{font-size:2rem;font-weight:700;margin:16px 0}
form{display:grid;gap:10px;margin-top:20px} button{font:inherit;font-weight:600;border-radius:12px;padding:12px;cursor:pointer;border:1px solid transparent}
</style></head><body><main>
<span class="tag">TEST MODE: no real payment</span>
<h1>Mock payment provider</h1>
<p>${escapeHtml(session.description)}</p>
<p>Customer: ${escapeHtml(session.customerEmail)}</p>
<div class="amount">${amount}</div>
<form method="post" action="/api/payments/mock/complete">
<input type="hidden" name="session" value="${t}">
${button("success", "Simulate successful payment", "background:#1677e5;color:#fff")}
${button("success_renewals_fail", "Successful payment, later renewals declined", "background:#fff;color:#1677e5;border-color:#1677e5")}
${button("decline", "Simulate declined payment", "background:#fff;color:#b91c1c;border-color:#fecaca")}
</form>
</main></body></html>`;
}
