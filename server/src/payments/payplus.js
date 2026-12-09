/**
 * PayPlus adapter, written only from PayPlus's published API documentation
 * (https://docs.payplus.co.il/en/payplus/latest/, read 2026-12-09). It has
 * not run against PayPlus: tests use a local stand-in (test/payplus.test.js).
 *
 * Documented endpoints used (base https://restapi.payplus.co.il/api/v1.0,
 * staging https://restapidev.payplus.co.il/api/v1.0; headers api-key and
 * secret-key):
 *   POST /Customers/Add                     -> data.customer_uid
 *   POST /PaymentPages/generateLink         -> data.page_request_uid, data.payment_page_link
 *   POST /Transactions/View                 -> data[].transaction / data[].data
 *   POST /Token/List                        -> data[] { token, customer_uid, last_4_digits, card_date_mmyy }
 *   POST /Transactions/Charge               -> data.transaction { uid, status_code, amount, ... }
 *   POST /Transactions/RefundByTransactionUID
 *   Callback authentication: header user-agent "PayPlus" and header hash =
 *     base64(HMAC-SHA256(body, secret key))   (validate-requests-received-from-payplus)
 *
 * Trust model:
 *   - The payment link is created server-to-server, so its amount, customer
 *     and more_info (our checkout ref) can't be changed by the browser.
 *   - A callback or browser return is only a hint. Nothing is granted until
 *     this server has fetched the transaction from PayPlus itself
 *     (/Transactions/View) and every attribute matches the checkout:
 *     approved status "000", transaction type, amount, currency, terminal,
 *     the PayPlus customer created for this checkout, and more_info = ref.
 *     A signed callback must also name this checkout's payment page request.
 *   - The card token is never taken from a request. It is read from PayPlus
 *     (/Token/List) for the customer this server created for the checkout,
 *     and must match the card of the verified transaction.
 *
 * Blocked until PayPlus confirms (PAYPLUS_TOKEN_RENEWALS_CONFIRMED=1):
 *   the docs do not say that a hosted-page payment with create_token stores
 *   its token under the customer passed to generateLink, nor how a declined
 *   token charge is reported, nor which lookup field matches more_info_1.
 *   Without that, renewals can't be promised, so checkout stays closed.
 *
 * PayPlus documents no idempotency key: a charge or refund whose answer is
 * lost is never sent again. It is looked up (/Transactions/View) and, if
 * still unknown, left for manual reconciliation.
 */
import crypto from "node:crypto";
import { config } from "../config.js";
import { InvalidNotification, PaymentOutcomeUnknown } from "./errors.js";

const APPROVED = "000";
const CHARGE_TYPES = new Set(["Charge"]); // the type shown in the documented callback example
const REF_RE = /^IQ-[A-Z0-9]{8}$/;

const toMajor = (minor) => Math.round(minor) / 100;
const sameAmount = (major, minor) => Math.round(Number(major) * 100) === minor;

/** Documented callback check: base64(HMAC-SHA256(body, secret)) in header "hash", user-agent "PayPlus". */
export function verifyCallbackSignature({ rawBody, headers }, secretKey) {
  if (headers["user-agent"] !== "PayPlus" || typeof headers.hash !== "string" || !rawBody) return false;
  const sign = (text) => crypto.createHmac("sha256", secretKey).update(text).digest("base64");
  // The docs' sample signs JSON.stringify(body); identical to the raw body when it is compact JSON.
  const candidates = [rawBody];
  try {
    candidates.push(JSON.stringify(JSON.parse(rawBody)));
  } catch {
    return false;
  }
  const given = Buffer.from(headers.hash);
  return candidates.some((text) => {
    const expected = Buffer.from(sign(text));
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  });
}

/** Stored renewal method: the PayPlus customer and its token (no card data). */
export const encodeMethod = ({ customerUid, token }) => `pp1|${customerUid}|${token}`;
export function decodeMethod(value) {
  const [v, customerUid, token] = String(value || "").split("|");
  return v === "pp1" && customerUid && token ? { customerUid, token } : null;
}

export function makePayPlusProvider(settings, { fetchImpl = fetch, timeoutMs = 30_000 } = {}) {
  async function call(path, body) {
    let res;
    try {
      res = await fetchImpl(`${settings.apiBase}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-key": settings.apiKey, "secret-key": settings.secretKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new PaymentOutcomeUnknown(`payplus ${path} unreachable: ${err.message}`);
    }
    const data = await res.json().catch(() => null);
    if (!data) throw new PaymentOutcomeUnknown(`payplus ${path}: HTTP ${res.status}, unreadable answer`);
    return { http: res.status, data };
  }
  const ok = (r) => r.http === 200 && r.data?.results?.code === 0;

  /** Server-side lookup: the transactions PayPlus reports for a query. */
  async function view(query) {
    const r = await call("/Transactions/View", query);
    if (!ok(r)) throw new PaymentOutcomeUnknown(`payplus view failed: HTTP ${r.http}`);
    const list = Array.isArray(r.data.data) ? r.data.data : [];
    return list.map((row) => ({ ...(row.transaction || {}), ...(row.data || {}), transaction_type: row.transaction_type ?? row.transaction?.type }));
  }

  /** Every attribute of a looked-up transaction against the checkout this server stored. */
  function check(tx, checkout) {
    if (!tx) return "not_found";
    if (tx.terminal_uid !== settings.terminalUid) return "terminal";
    if (tx.customer_uid !== checkout.provider_customer_ref) return "customer";
    if (tx.more_info !== checkout.ref) return "reference";
    if (tx.currency !== checkout.currency) return "currency";
    if (!sameAmount(tx.amount, checkout.amount_minor)) return "amount";
    if (!CHARGE_TYPES.has(tx.transaction_type)) return "type";
    return null;
  }

  /** The token PayPlus holds for our customer, matching the card that paid. */
  async function tokenFor(customerUid, tx) {
    const r = await call("/Token/List", { terminal_uid: settings.terminalUid, customer_uid: customerUid });
    if (!ok(r)) return null;
    const last4 = tx.card_information?.four_digits;
    const tokens = (Array.isArray(r.data.data) ? r.data.data : []).filter(
      (t) => t.customer_uid === customerUid && t.token && (!last4 || t.last_4_digits === last4),
    );
    return tokens.length === 1 ? tokens[0].token : null;
  }

  async function settle(checkout, transactionUid) {
    const [tx] = await view({ transaction_uid: transactionUid });
    const base = { ref: checkout.ref, amountMinor: checkout.amount_minor, currency: checkout.currency };
    const mismatch = check(tx, checkout);
    if (mismatch) return { type: "ignored", ref: checkout.ref, reason: `verification_failed:${mismatch}` };
    if (tx.status_code !== APPROVED) {
      return { ...base, type: "payment_failed", providerTxnId: tx.uid ?? transactionUid, failureReason: `payplus_${tx.status_code}` };
    }
    const token = await tokenFor(checkout.provider_customer_ref, tx);
    return {
      ...base,
      type: "payment_succeeded",
      providerTxnId: tx.uid ?? transactionUid,
      paymentMethodToken: token ? encodeMethod({ customerUid: checkout.provider_customer_ref, token }) : null,
    };
  }

  return {
    name: "payplus",
    capabilities: { merchantInitiatedCharges: true, managedSubscriptions: false },
    idempotentCharges: false,
    idempotentRefunds: false,
    /** Checkout promises renewals; open it only once token renewals are confirmed. */
    acceptsCheckouts: settings.renewalsConfirmed,

    async createCheckoutSession({ ref, amountMinor, currency, customerEmail, providerCustomerRef }) {
      if (currency !== "ILS") throw new Error(`PayPlus checkout is set up for ILS only, got ${currency}`);
      let customerUid = providerCustomerRef;
      if (!customerUid) {
        const c = await call("/Customers/Add", { email: customerEmail, customer_name: customerEmail });
        customerUid = ok(c) ? c.data.data?.customer_uid : null;
        if (!customerUid) throw new Error("PayPlus customer could not be created");
      }
      const back = `${settings.callbackBase}/api/payments/payplus/return?ref=${encodeURIComponent(ref)}`;
      const r = await call("/PaymentPages/generateLink", {
        payment_page_uid: settings.paymentPageUid,
        amount: toMajor(amountMinor),
        currency_code: "ILS",
        charge_method: 1, // documented: 1 - Charge (J4)
        create_token: true,
        sendEmailApproval: false,
        sendEmailFailure: false,
        customer: { uid: customerUid, email: customerEmail, customer_name: customerEmail },
        more_info: ref,
        refURL_success: back,
        refURL_failure: `${back}&failed=1`,
        refURL_cancel: `${back}&failed=1`,
        refURL_callback: `${settings.callbackBase}/api/payments/payplus/notify`,
      });
      const link = r.data?.data?.payment_page_link;
      const pageRequestUid = r.data?.data?.page_request_uid;
      if (!ok(r) || !link || !pageRequestUid) throw new Error("PayPlus payment link could not be created");
      return {
        redirect: { url: link, method: "GET" },
        providerSessionRef: pageRequestUid,
        providerCustomerRef: customerUid,
      };
    },

    /**
     * A callback (signed) or the buyer's return (unsigned). Either way the
     * transaction is fetched from PayPlus and checked before anything is granted.
     */
    async parseNotification({ rawBody, headers, query = {} }, { findCheckout } = {}) {
      let transactionUid;
      let ref;
      if (rawBody) {
        if (!verifyCallbackSignature({ rawBody, headers }, settings.secretKey)) throw new InvalidNotification("bad signature");
        const body = JSON.parse(rawBody);
        transactionUid = body?.transaction?.uid;
        ref = body?.transaction?.more_info;
        const checkout = REF_RE.test(ref || "") && findCheckout ? await findCheckout(ref) : null;
        if (!checkout || checkout.provider !== "payplus") throw new InvalidNotification("unknown checkout");
        const pageRequest = body?.transaction?.payment_request_uid;
        if (pageRequest && pageRequest !== checkout.provider_session_ref) {
          return { type: "ignored", ref, reason: "verification_failed:page_request" };
        }
        if (checkout.status !== "pending") return { type: "ignored", ref, reason: "already_settled" };
        if (!transactionUid) throw new InvalidNotification("no transaction");
        return settle(checkout, transactionUid);
      }
      ref = String(query.ref || "");
      const checkout = REF_RE.test(ref) && findCheckout ? await findCheckout(ref) : null;
      if (!checkout || checkout.provider !== "payplus") throw new InvalidNotification("unknown checkout");
      if (checkout.status !== "pending") return { type: "ignored", ref, reason: "already_settled" };
      if (query.failed === "1" || !query.transaction_uid) return { type: "ignored", ref, reason: "no_transaction" };
      return settle(checkout, String(query.transaction_uid));
    },

    /** Reconciliation: finds this checkout's payment at PayPlus by its customer and reference. */
    async findCheckoutPayment(checkout) {
      if (!checkout.provider_customer_ref) return null;
      const rows = await view({ customer_uid: checkout.provider_customer_ref, more_info: checkout.ref });
      const approved = rows.filter((tx) => !check(tx, checkout) && tx.status_code === APPROVED);
      if (approved.length === 0) return null;
      return settle(checkout, approved[0].uid);
    },

    async chargeSavedPaymentMethod({ token, amountMinor, currency, idempotencyKey }) {
      const method = decodeMethod(token);
      if (!method) return { ok: false, failureReason: "no_saved_method" };
      if (currency !== "ILS") throw new Error(`PayPlus renewals are set up for ILS only, got ${currency}`);
      const r = await call("/Transactions/Charge", {
        terminal_uid: settings.terminalUid,
        cashier_uid: settings.cashierUid,
        use_token: true,
        token: method.token,
        customer_uid: method.customerUid,
        amount: toMajor(amountMinor),
        currency_code: "ILS",
        credit_terms: 1, // documented: 1-regular
        more_info_1: idempotencyKey,
      });
      const tx = r.data?.data?.transaction;
      if (ok(r) && tx?.status_code === APPROVED && tx.uid && sameAmount(tx.amount, amountMinor)) {
        return { ok: true, providerTxnId: tx.uid };
      }
      if (tx?.status_code && tx.status_code !== APPROVED) {
        return { ok: false, providerTxnId: tx.uid ?? null, failureReason: `payplus_${tx.status_code}` };
      }
      throw new PaymentOutcomeUnknown(`payplus charge: HTTP ${r.http}, results ${r.data?.results?.code}`);
    },

    /** Never charges: asks PayPlus whether a charge with this key exists. */
    async lookupCharge({ idempotencyKey, token }) {
      const method = decodeMethod(token);
      if (!method) return null;
      const rows = await view({ customer_uid: method.customerUid, more_info: idempotencyKey });
      // Only rows that carry this exact key: a broader lookup must never settle a renewal.
      const mine = rows.filter(
        (tx) =>
          tx.terminal_uid === settings.terminalUid &&
          tx.customer_uid === method.customerUid &&
          (tx.more_info_1 === idempotencyKey || tx.more_info === idempotencyKey),
      );
      const paid = mine.find((tx) => tx.status_code === APPROVED);
      if (paid) return { ok: true, providerTxnId: paid.uid };
      if (mine.length) return { ok: false, providerTxnId: mine[0].uid ?? null, failureReason: `payplus_${mine[0].status_code}` };
      return null;
    },

    async refundPayment({ providerTxnId, amountMinor, currency }) {
      if (currency !== "ILS") throw new Error(`PayPlus refunds are set up for ILS only, got ${currency}`);
      const r = await call("/Transactions/RefundByTransactionUID", { transaction_uid: providerTxnId, amount: toMajor(amountMinor) });
      const tx = r.data?.data?.transaction;
      if (ok(r) && tx?.status_code === APPROVED && tx.uid) return { ok: true, refundTxnId: tx.uid };
      throw new PaymentOutcomeUnknown(`payplus refund: HTTP ${r.http}, results ${r.data?.results?.code}`);
    },
  };
}

/** The configured provider, or null while any credential is missing. */
export function payPlusFromConfig() {
  const p = config.payplus;
  if (!p.apiKey || !p.secretKey || !p.paymentPageUid || !p.terminalUid || !p.cashierUid || !p.apiBase) return null;
  return makePayPlusProvider(p);
}
