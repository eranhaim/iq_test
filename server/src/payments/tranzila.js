/**
 * Tranzila adapter, written from Tranzila's published documentation
 * (docs.tranzila.com, read 2026-12-09):
 *   - Hosted page "DirectNG": https://directng.tranzila.com/<terminal>/iframenew.php
 *     (docs: payments-and-billing/iframe-integration-directng). The legacy
 *     direct.tranzila.com page ends support on 1 January 2027 and is not used.
 *   - Transactions API: POST https://api.tranzila.com/v1/transaction/credit_card/create
 *     (docs: payments-and-billing/tranzila-transactions-api-1).
 *   - API authentication headers X-tranzila-api-{app-key,request-time,nonce,access-token}
 *     (docs: payments-and-billing/authentication).
 *
 * Design: the documentation describes no way to verify that a notify/return
 * request really comes from Tranzila, and no API to look a transaction up.
 * So nothing a browser or callback sends is trusted:
 *
 *   1. The hosted page runs with tranmode=K ("create token without checking
 *      card"): the buyer enters the card at Tranzila, nothing is charged, and
 *      Tranzila returns a card token (TranzilaTK).
 *   2. This server charges the first amount itself with that token through the
 *      authenticated Transactions API. Only the API's answer to our own call
 *      can mark a checkout paid. A forged callback can at most make us charge
 *      a token that Tranzila issued to our terminal, for the amount we set.
 *   3. Renewals charge the same token the same way. Refunds are API credits.
 *
 * Duplicate protection: every charge carries the DCdisable user-defined field
 * (docs: "a unique value for each transaction", checked "up to 24 hours
 * back"; the terminal must define it as field 20). Billing never re-sends
 * the same key after IDEMPOTENCY_WINDOW_MS (see idempotencyWindowMs).
 *
 * Outcome rules for an API call:
 *   error_code 0 and processor_response_code "000"  -> success
 *   a processor_response_code other than "000"       -> declined (the card
 *                                                      processor answered)
 *   anything else (network error, timeout, HTTP error,
 *   an error without a processor answer, e.g. a
 *   DCdisable duplicate)                              -> outcome unknown (throw)
 *
 * TO CONFIRM WITH TRANZILA before going live (not in the documentation read):
 *   - the names of the card-expiry fields sent back by the hosted page
 *     (EXPIRY_FIELDS below); a token charge needs the expiry;
 *   - that a token charge without CVV is allowed on the terminal;
 *   - the error returned for a DCdisable duplicate;
 *   - whether credits need anything beyond reference_txn_id and
 *     authorization_number.
 */
import crypto from "node:crypto";
import { config } from "../config.js";
import { InvalidNotification, PaymentOutcomeUnknown } from "./errors.js";

/** Field names for the card expiry on the hosted page's response. NOT DOCUMENTED: confirm. */
export const EXPIRY_FIELDS = { month: ["expmonth", "expiry_month"], year: ["expyear", "expiry_year"] };

/** DCdisable is checked 24 h back; stay well inside that. */
export const IDEMPOTENCY_WINDOW_MS = 20 * 60 * 60 * 1000;

const CREATE_PATH = "/v1/transaction/credit_card/create";
const HOSTED_LANG = { he: "il", ru: "ru", es: "es" }; // documented values; others use the page default
const REF_RE = /IQ-[A-Z0-9]{8}/;

const toMajor = (minor) => Math.round(minor) / 100;
const toMinor = (major) => Math.round(Number(major) * 100);

/** The four documented authentication headers. */
export function authHeaders({ appKey, secret }, nowSeconds = Math.floor(Date.now() / 1000)) {
  const time = String(nowSeconds);
  const nonce = crypto.randomBytes(40).toString("hex");
  const accessToken = crypto.createHmac("sha256", secret + time + nonce).update(appKey).digest("hex");
  return {
    "X-tranzila-api-app-key": appKey,
    "X-tranzila-api-request-time": time,
    "X-tranzila-api-nonce": nonce,
    "X-tranzila-api-access-token": accessToken,
  };
}

/** Saved payment method: token and expiry, stored as one string. No card number. */
export const encodeMethod = ({ token, month, year }) => `tzk1|${token}|${month}|${year}`;
export function decodeMethod(value) {
  const [v, token, month, year] = String(value || "").split("|");
  if (v !== "tzk1" || !token || !month || !year) return null;
  return { token, month: Number(month), year: Number(year) };
}

/** providerTxnId keeps what a later credit needs: the transaction, its approval and the method. */
const encodeTxn = ({ transactionId, authNumber, method }) =>
  `${transactionId}|${authNumber}|${encodeMethod(method)}`;
function decodeTxn(value) {
  const [transactionId, authNumber, ...rest] = String(value || "").split("|");
  const method = decodeMethod(rest.join("|"));
  if (!transactionId || !authNumber || !method) return null;
  return { transactionId, authNumber, method };
}

function first(fields, names) {
  for (const n of names) if (fields[n] != null && fields[n] !== "") return String(fields[n]);
  return null;
}

function parseExpiry(fields) {
  const month = Number(first(fields, EXPIRY_FIELDS.month));
  let year = Number(first(fields, EXPIRY_FIELDS.year));
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year <= 0) return null;
  if (year < 100) year += 2000; // the API's own responses use YY; its request examples use YYYY
  return { month, year };
}

function parseFields(rawBody, headers, query) {
  let body = {};
  const type = headers["content-type"] || "";
  if (rawBody) {
    if (type.includes("application/json")) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        throw new InvalidNotification("unreadable body");
      }
    } else {
      body = Object.fromEntries(new URLSearchParams(rawBody));
    }
  }
  return { ...query, ...body };
}

export function makeTranzilaProvider(settings, { fetchImpl = fetch, timeoutMs = 30_000 } = {}) {
  const apiTerminal = settings.tokenTerminal || settings.terminal;

  async function createTransaction(body) {
    let res;
    try {
      res = await fetchImpl(`${settings.apiBase}${CREATE_PATH}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(settings) },
        body: JSON.stringify({ terminal_name: apiTerminal, response_language: "english", ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new PaymentOutcomeUnknown(`tranzila unreachable: ${err.message}`);
    }
    let data;
    try {
      data = await res.json();
    } catch {
      throw new PaymentOutcomeUnknown(`tranzila HTTP ${res.status}, unreadable answer`);
    }
    const result = data?.transaction_result;
    const code = result?.processor_response_code != null ? String(result.processor_response_code) : null;
    if (res.ok && data.error_code === 0 && code === "000") {
      return { ok: true, result };
    }
    if (code && code !== "000") {
      return { ok: false, failureReason: `tranzila_${code}` };
    }
    throw new PaymentOutcomeUnknown(`tranzila HTTP ${res.status}, error_code ${data?.error_code}`);
  }

  async function charge({ method, amountMinor, currency, idempotencyKey, description }) {
    if (currency !== "ILS") throw new Error(`Tranzila adapter only charges ILS, got ${currency}`);
    const outcome = await createTransaction({
      txn_type: "debit",
      txn_currency_code: "ILS",
      card_number: method.token,
      expire_month: method.month,
      expire_year: method.year,
      items: [{ name: description.slice(0, 100), type: "I", unit_price: toMajor(amountMinor), units_number: 1 }],
      user_defined_fields: [{ name: "DCdisable", value: idempotencyKey.slice(0, 254) }],
    });
    if (!outcome.ok) return outcome;
    const { transaction_id: transactionId, auth_number: authNumber } = outcome.result;
    if (transactionId == null || !authNumber) {
      throw new PaymentOutcomeUnknown("tranzila approved without transaction id or approval number");
    }
    return { ok: true, providerTxnId: encodeTxn({ transactionId, authNumber, method }) };
  }

  return {
    name: "tranzila",
    capabilities: { merchantInitiatedCharges: true, managedSubscriptions: false },
    idempotencyWindowMs: IDEMPOTENCY_WINDOW_MS,
    /** The hosted page only creates a token; this server charges (see the file header). */
    chargesAfterCheckout: true,

    createCheckoutSession({ ref, amountMinor, currency, description, customerEmail, lang }) {
      if (currency !== "ILS") throw new Error(`Tranzila adapter only charges ILS, got ${currency}`);
      const back = `${settings.callbackBase}/api/payments/tranzila/return?ref=${encodeURIComponent(ref)}`;
      const fields = {
        sum: toMajor(amountMinor).toFixed(2),
        currency: "1", // documented: 1 - NIS
        tranmode: "K", // documented: create token without checking card
        email: customerEmail,
        pdesc: description,
        success_url_address: back,
        fail_url_address: `${back}&failed=1`,
        notify_url_address: `${settings.callbackBase}/api/payments/tranzila/notify?ref=${encodeURIComponent(ref)}`,
      };
      if (HOSTED_LANG[lang]) fields.lang = HOSTED_LANG[lang];
      return {
        redirect: {
          url: `${settings.directBase}/${encodeURIComponent(settings.terminal)}/iframenew.php`,
          method: "POST",
          fields,
        },
      };
    },

    /**
     * Reads the hosted page's callback (return URL or notify), then charges the
     * checkout amount itself. `checkout` is the server's own record for the ref
     * ({ ref, status, amount_minor, currency }); its amount is what is charged.
     */
    async parseNotification({ rawBody, headers, query = {} }, { findCheckout } = {}) {
      const fields = parseFields(rawBody, headers, query);
      const ref = (typeof fields.ref === "string" && REF_RE.test(fields.ref) ? fields.ref : null) ??
        String(fields.pdesc || "").match(REF_RE)?.[0] ?? null;
      if (!ref || !findCheckout) throw new InvalidNotification("no checkout reference");
      const checkout = await findCheckout(ref);
      if (!checkout || checkout.provider !== "tranzila") throw new InvalidNotification("unknown checkout");
      if (checkout.status !== "pending") return { type: "ignored", ref, reason: "already_settled" };
      if (fields.failed === "1") return { type: "ignored", ref, reason: "hosted_page_failed" };

      const token = first(fields, ["TranzilaTK"]);
      if (!token) return { type: "ignored", ref, reason: "no_token" };
      const expiry = parseExpiry(fields);
      const base = { ref, amountMinor: checkout.amount_minor, currency: checkout.currency };
      if (!expiry) {
        return { ...base, type: "payment_failed", providerTxnId: null, failureReason: "token_without_expiry" };
      }
      const method = { token, ...expiry };
      const result = await charge({
        method,
        amountMinor: checkout.amount_minor,
        currency: checkout.currency,
        idempotencyKey: `checkout:${ref}`,
        description: `IQSona ${ref}`,
      });
      return result.ok
        ? { ...base, type: "payment_succeeded", providerTxnId: result.providerTxnId, paymentMethodToken: encodeMethod(method) }
        : { ...base, type: "payment_failed", providerTxnId: null, failureReason: result.failureReason };
    },

    async chargeSavedPaymentMethod({ token, amountMinor, currency, idempotencyKey, description }) {
      const method = decodeMethod(token);
      if (!method) return { ok: false, failureReason: "no_saved_method" };
      return charge({ method, amountMinor, currency, idempotencyKey, description });
    },

    async refundPayment({ providerTxnId, amountMinor, currency, idempotencyKey }) {
      const txn = decodeTxn(providerTxnId);
      if (!txn) throw new Error("Tranzila payment has no stored transaction details; refund it in my.tranzila");
      if (currency !== "ILS") throw new Error(`Tranzila adapter only refunds ILS, got ${currency}`);
      let res;
      try {
        res = await fetchImpl(`${settings.apiBase}${CREATE_PATH}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders(settings) },
          body: JSON.stringify({
            terminal_name: apiTerminal,
            response_language: "english",
            txn_type: "credit",
            txn_currency_code: "ILS",
            card_number: txn.method.token,
            expire_month: txn.method.month,
            expire_year: txn.method.year,
            reference_txn_id: Number(txn.transactionId),
            authorization_number: txn.authNumber,
            items: [{ name: "Refund", type: "I", unit_price: toMajor(amountMinor), units_number: 1 }],
            user_defined_fields: [{ name: "DCdisable", value: idempotencyKey.slice(0, 254) }],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        throw new Error(`tranzila unreachable: ${err.message}`);
      }
      const data = await res.json().catch(() => null);
      const code = data?.transaction_result?.processor_response_code;
      if (res.ok && data?.error_code === 0 && String(code) === "000") {
        return { ok: true, refundTxnId: String(data.transaction_result.transaction_id) };
      }
      // Documented: 23002 = already credited (or more than the original).
      if (data?.error_code === 23002) return { ok: true, refundTxnId: `already_credited:${txn.transactionId}` };
      throw new Error(`tranzila refund not done: HTTP ${res.status}, error_code ${data?.error_code}`);
    },

    // No lookupCharge: Tranzila documents no transaction lookup API. Unknown
    // outcomes are left for reconciliation in my.tranzila (docs/payments-tranzila.md).
  };
}

/** The configured provider, or null when its settings are incomplete. */
export function tranzilaFromConfig() {
  const t = config.tranzila;
  if (!t.terminal || !t.appKey || !t.secret) return null;
  return makeTranzilaProvider(t);
}
