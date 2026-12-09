/**
 * PayPlus adapter against a local stand-in for the documented PayPlus API
 * (Customers/Add, PaymentPages/generateLink, Transactions/View, Token/List,
 * Transactions/Charge, Transactions/RefundByTransactionUID) and the
 * documented callback signature. Nothing here reaches PayPlus.
 *
 * Where PayPlus's documentation is silent, the stand-in makes the assumption
 * the adapter is blocked on (PAYPLUS_TOKEN_RENEWALS_CONFIRMED): a hosted-page
 * token is listed under the customer given to generateLink, and a lookup by
 * more_info also matches more_info_1.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, beforeEach, describe, test } from "node:test";
import { PLAN } from "../src/billing/plan.js";
import { Browser, setup, signIn, teardown } from "./helpers.js";
import { sheet } from "./fixtures.js";

const KEY = "pp-test-key";
const SECRET = "pp-test-secret";
const TERMINAL = "term-1";
const DAY = 24 * 60 * 60 * 1000;

// ---- Stand-in for PayPlus ---------------------------------------------------
const pp = {
  customers: new Map(),
  pages: new Map(), // page_request_uid -> generateLink body
  txns: [],
  tokens: [], // { token, customer_uid, last_4_digits }
  calls: [],
  seq: 0,
  reset() {
    this.customers.clear();
    this.pages.clear();
    this.txns = [];
    this.tokens = [];
    this.calls = [];
  },
  uid: (p) => `${p}-${(pp.seq += 1)}`,
};

const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const send = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const okBody = (data) => send(200, { results: { code: 0, status: "success", description: "" }, data });
  if (req.headers["api-key"] !== KEY || req.headers["secret-key"] !== SECRET) return send(401, { results: { code: 1, status: "error" } });
  const path = req.url.replace(/^\/api\/v1\.0/, "");
  const body = JSON.parse(raw || "{}");
  pp.calls.push({ path, body });
  switch (path) {
    case "/Customers/Add": {
      const uid = pp.uid("cust");
      pp.customers.set(uid, body);
      return okBody({ customer_uid: uid });
    }
    case "/PaymentPages/generateLink": {
      const uid = pp.uid("pagereq");
      pp.pages.set(uid, body);
      return okBody({ page_request_uid: uid, payment_page_link: `https://payments.example.test/${uid}` });
    }
    case "/Transactions/View": {
      const rows = pp.txns.filter((t) =>
        body.transaction_uid
          ? t.uid === body.transaction_uid
          : t.customer_uid === body.customer_uid && (t.more_info === body.more_info || t.more_info_1 === body.more_info),
      );
      return okBody(rows.map((t) => ({
        transaction_type: t.type,
        transaction: { uid: t.uid, status_code: t.status_code, amount: t.amount, currency: t.currency, more_info: t.more_info, more_info_1: t.more_info_1 },
        data: { customer_uid: t.customer_uid, terminal_uid: t.terminal_uid, card_information: { four_digits: t.last4 } },
      })));
    }
    case "/Token/List":
      return okBody(pp.tokens.filter((t) => t.customer_uid === body.customer_uid));
    case "/Transactions/Charge": {
      const tok = pp.tokens.find((t) => t.token === body.token && t.customer_uid === body.customer_uid);
      if (!tok) return send(422, { results: { code: 1, status: "error", description: "token" } });
      const kind = tok.behaviour || "ok";
      const t = {
        uid: pp.uid("txn"), type: "Charge", terminal_uid: body.terminal_uid, customer_uid: body.customer_uid,
        amount: body.amount, currency: body.currency_code, more_info_1: body.more_info_1, last4: tok.last_4_digits,
        status_code: kind === "decline" ? "003" : "000",
      };
      pp.txns.push(t);
      if (kind === "lost") return res.destroy(); // charged, answer lost
      return okBody({ transaction: { uid: t.uid, status_code: t.status_code, amount: t.amount, currency: t.currency } });
    }
    case "/Transactions/RefundByTransactionUID": {
      const t = pp.txns.find((x) => x.uid === body.transaction_uid);
      if (!t || pp.refundFails) return res.destroy();
      const r = { uid: pp.uid("refund"), type: "Refund", amount: body.amount, status_code: "000", refunds: t.uid };
      pp.txns.push(r);
      return okBody({ transaction: { uid: r.uid, status_code: "000", amount: r.amount } });
    }
    default:
      return send(404, {});
  }
});

/** The buyer paying on the hosted page: PayPlus records the charge and the token. */
function payOnPage(pageRequestUid, { status = "000", amount, currency = "ILS", moreInfo, customer, last4 = "4242", behaviour } = {}) {
  const page = pp.pages.get(pageRequestUid);
  const t = {
    uid: pp.uid("txn"), type: "Charge", terminal_uid: TERMINAL, customer_uid: customer ?? page.customer.uid,
    amount: amount ?? page.amount, currency, more_info: moreInfo ?? page.more_info, status_code: status, last4,
    payment_request_uid: pageRequestUid,
  };
  pp.txns.push(t);
  if (status === "000") pp.tokens.push({ token: pp.uid("tok"), customer_uid: t.customer_uid, last_4_digits: last4, behaviour });
  return t;
}

/** The documented callback: JSON body, user-agent PayPlus, hash = base64 HMAC-SHA256. */
function callbackFor(t, { secret = SECRET, tamper } = {}) {
  const body = {
    transaction_type: "Charge",
    transaction: { uid: t.uid, payment_request_uid: t.payment_request_uid, more_info: t.more_info, status_code: t.status_code, amount: t.amount, currency: t.currency },
    data: { customer_uid: t.customer_uid, terminal_uid: t.terminal_uid, card_information: { four_digits: t.last4 } },
  };
  const raw = JSON.stringify(body);
  const hash = crypto.createHmac("sha256", secret).update(raw).digest("base64");
  return { raw: tamper ? tamper(raw) : raw, headers: { "content-type": "application/json", "user-agent": "PayPlus", hash } };
}

// ---- App --------------------------------------------------------------------
let sql;
let app;
let clock;
let runBilling;
let config;
let payplus;

before(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  Object.assign(process.env, {
    PAYPLUS_API_BASE: `http://127.0.0.1:${server.address().port}/api/v1.0`,
    PAYPLUS_API_KEY: KEY,
    PAYPLUS_SECRET_KEY: SECRET,
    PAYPLUS_PAYMENT_PAGE_UID: "page-1",
    PAYPLUS_TERMINAL_UID: TERMINAL,
    PAYPLUS_CASHIER_UID: "cashier-1",
    PAYPLUS_TOKEN_RENEWALS_CONFIRMED: "1",
  });
  ({ sql, app } = await setup());
  ({ clock } = await import("../src/clock.js"));
  ({ runBilling } = await import("../src/billing/subscriptions.js"));
  ({ config } = await import("../src/config.js"));
  payplus = await import("../src/payments/payplus.js");
  config.paymentProvider = "payplus";
});
after(async () => {
  config.paymentProvider = "mock";
  server.close();
  await teardown();
});
beforeEach(async () => {
  clock.reset();
  pp.reset();
  pp.refundFails = false;
  config.payplus.renewalsConfirmed = true;
  // Each test looks at its own buyer: earlier subscriptions are out of the way.
  await sql`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL`;
  await sql`UPDATE checkouts SET status = 'failed' WHERE status = 'pending'`;
});

const consent = { accepted: true, termsVersion: PLAN.termsVersion };

async function checkout() {
  const b = new Browser(app);
  const email = `pp-${crypto.randomBytes(4).toString("hex")}@example.test`;
  const { json } = await b.post("/api/me/quiz-attempts", { answers: sheet() });
  await b.post(`/api/me/quiz-attempts/${json.id}/email`, { email });
  const co = await b.post("/api/checkout", { attemptId: json.id, lang: "en", consent });
  assert.equal(co.status, 200, JSON.stringify(co.json));
  const [row] = await sql`SELECT * FROM checkouts WHERE ref = ${co.json.ref}`;
  return { b, email, ref: co.json.ref, redirect: co.json.redirect, row };
}

const notify = ({ raw, headers }) =>
  app.request("/api/payments/payplus/notify", { method: "POST", headers, body: raw });
const back = (ref, transactionUid) =>
  app.request(`/api/payments/payplus/return?ref=${ref}${transactionUid ? `&transaction_uid=${transactionUid}` : ""}`);
const checkoutStatus = async (ref) => (await sql`SELECT status FROM checkouts WHERE ref = ${ref}`)[0].status;
const paidPayments = (ref) => sql`
  SELECT p.* FROM payments p JOIN checkouts c ON c.id = p.checkout_id WHERE c.ref = ${ref} AND p.status = 'paid'`;

describe("checkout and initial payment", () => {
  test("the payment link is made server-side with the amount, our customer and the checkout ref", async () => {
    const { ref, redirect, row } = await checkout();
    assert.match(redirect.url, /^https:\/\/payments\.example\.test\//);
    const page = pp.pages.get(row.provider_session_ref);
    assert.equal(page.amount, 3);
    assert.equal(page.currency_code, "ILS");
    assert.equal(page.charge_method, 1);
    assert.equal(page.create_token, true);
    assert.equal(page.more_info, ref);
    assert.equal(page.customer.uid, row.provider_customer_ref);
    assert.ok(pp.customers.has(row.provider_customer_ref));
  });

  test("checkout stays closed until token renewals are confirmed", async () => {
    config.payplus.renewalsConfirmed = false;
    const b = new Browser(app);
    const { json } = await b.post("/api/me/quiz-attempts", { answers: sheet() });
    await b.post(`/api/me/quiz-attempts/${json.id}/email`, { email: "closed@example.test" });
    const co = await b.post("/api/checkout", { attemptId: json.id, lang: "en", consent });
    assert.equal(co.status, 503);
    assert.equal(pp.calls.length, 0);
  });

  test("a signed callback, verified by lookup, pays the checkout and binds the customer's own token", async () => {
    const { ref, row } = await checkout();
    const t = payOnPage(row.provider_session_ref);
    const res = await notify(callbackFor(t));
    assert.equal(res.status, 200);
    assert.equal(await checkoutStatus(ref), "paid");
    const [sub] = await sql`SELECT s.* FROM subscriptions s JOIN checkouts c ON c.user_id = s.user_id WHERE c.ref = ${ref}`;
    const token = pp.tokens.find((x) => x.customer_uid === row.provider_customer_ref).token;
    assert.equal(sub.provider_ref, `pp1|${row.provider_customer_ref}|${token}`);
    assert.ok(pp.calls.some((c) => c.path === "/Transactions/View" && c.body.transaction_uid === t.uid));
  });

  test("the browser return is only a hint: the same lookup decides", async () => {
    const { ref, row } = await checkout();
    const t = payOnPage(row.provider_session_ref);
    const res = await back(ref, t.uid);
    assert.equal(res.status, 303);
    assert.match(res.headers.get("location"), new RegExp(`/checkout/return\\?ref=${ref}$`));
    assert.equal(await checkoutStatus(ref), "paid");
  });

  test("a declined payment leaves the checkout failed and unlocks nothing", async () => {
    const { ref, row } = await checkout();
    const t = payOnPage(row.provider_session_ref, { status: "003" });
    await back(ref, t.uid);
    assert.equal(await checkoutStatus(ref), "failed");
    assert.equal((await paidPayments(ref)).length, 0);
  });

  test("forged callbacks are refused: bad signature, wrong secret, missing PayPlus user-agent", async () => {
    const { ref, row } = await checkout();
    const t = payOnPage(row.provider_session_ref);
    const tampered = callbackFor(t, { tamper: (raw) => raw.replace(t.uid, "txn-forged") });
    assert.equal((await notify(tampered)).status, 400);
    assert.equal((await notify(callbackFor(t, { secret: "guess" }))).status, 400);
    const noAgent = callbackFor(t);
    noAgent.headers["user-agent"] = "curl";
    assert.equal((await notify(noAgent)).status, 400);
    assert.equal(await checkoutStatus(ref), "pending");
    assert.ok(!pp.calls.some((c) => c.path === "/Transactions/View"), "no lookup for unauthenticated callbacks");
  });

  test("a made-up transaction id in the return URL grants nothing", async () => {
    const { ref } = await checkout();
    await back(ref, "txn-does-not-exist");
    assert.equal(await checkoutStatus(ref), "pending");
  });

  test("duplicate and concurrent callbacks record one payment", async () => {
    const { ref, row } = await checkout();
    const t = payOnPage(row.provider_session_ref);
    await Promise.all([notify(callbackFor(t)), notify(callbackFor(t)), back(ref, t.uid)]);
    await notify(callbackFor(t));
    assert.equal((await paidPayments(ref)).length, 1);
    assert.equal(await checkoutStatus(ref), "paid");
  });

  for (const [name, change, reason] of [
    ["a lower amount", { amount: 0.5 }, "amount"],
    ["another currency", { currency: "USD" }, "currency"],
    ["another order reference", { moreInfo: "IQ-OTHERREF" }, "reference"],
  ]) {
    test(`a transaction with ${name} is rejected and audited`, async () => {
      const { ref, row } = await checkout();
      const t = payOnPage(row.provider_session_ref, change);
      await back(ref, t.uid);
      assert.equal(await checkoutStatus(ref), "pending");
      const [ev] = await sql`SELECT props FROM events WHERE name = 'payment_verification_failed' AND props->>'ref' = ${ref} ORDER BY created_at DESC LIMIT 1`;
      assert.equal(ev.props.reason, `verification_failed:${reason}`);
    });
  }

  test("another buyer's paid transaction can't settle this checkout", async () => {
    const a = await checkout();
    const b = await checkout();
    const ta = payOnPage(a.row.provider_session_ref);
    await back(b.ref, ta.uid);
    assert.equal(await checkoutStatus(b.ref), "pending");
    const signed = callbackFor({ ...ta, more_info: b.ref });
    await notify(signed);
    assert.equal(await checkoutStatus(b.ref), "pending", "page request of A doesn't match B");
  });

  test("cross-account token substitution: only a token of this checkout's own customer is bound", async () => {
    const { ref, row } = await checkout();
    const t = payOnPage(row.provider_session_ref);
    // Remove the buyer's real token; another customer's token exists.
    pp.tokens = [{ token: "victim-token", customer_uid: "cust-victim", last_4_digits: "4242" }];
    await notify(callbackFor(t));
    assert.equal(await checkoutStatus(ref), "paid");
    const [sub] = await sql`SELECT s.provider_ref FROM subscriptions s JOIN checkouts c ON c.user_id = s.user_id WHERE c.ref = ${ref}`;
    assert.equal(sub.provider_ref, null, "no token bound rather than someone else's");
  });

  test("a lost callback is found by reconciliation and verified the same way", async () => {
    const { ref, row } = await checkout();
    payOnPage(row.provider_session_ref);
    assert.equal((await runBilling()).checkoutsReconciled, 0, "too early");
    clock.advance(11 * 60 * 1000);
    assert.equal((await runBilling()).checkoutsReconciled, 1);
    assert.equal(await checkoutStatus(ref), "paid");
  });
});

describe("renewals, cancellation and refunds", () => {
  async function member(behaviour) {
    const c = await checkout();
    const t = payOnPage(c.row.provider_session_ref, { behaviour });
    await notify(callbackFor(t));
    const [user] = await sql`SELECT user_id FROM checkouts WHERE ref = ${c.ref}`;
    pp.calls = [];
    return { ...c, userId: user.user_id };
  }
  const charges = () => pp.calls.filter((c) => c.path === "/Transactions/Charge");
  const subOf = async (userId) => (await sql`SELECT * FROM subscriptions WHERE user_id = ${userId}`)[0];

  test("the first renewal charges 60 ILS with the saved token, once", async () => {
    const m = await member();
    clock.advance(PLAN.introDays * DAY + 60_000);
    assert.equal((await runBilling()).renewed, 1);
    assert.equal(charges().length, 1);
    assert.equal(charges()[0].body.amount, 60);
    assert.equal(charges()[0].body.use_token, true);
    assert.match(charges()[0].body.more_info_1, /^renewal:/);
    assert.equal((await subOf(m.userId)).status, "active");
    assert.equal((await runBilling()).renewed, 0);
    assert.equal(charges().length, 1);
  });

  test("a declined renewal ends premium and is retried later with a new attempt", async () => {
    const m = await member("decline");
    clock.advance(PLAN.introDays * DAY + 60_000);
    assert.equal((await runBilling()).failed, 1);
    assert.equal((await subOf(m.userId)).status, "past_due");
  });

  test("a lost answer is never charged again: the lookup finds the charge", async () => {
    const m = await member("lost");
    clock.advance(PLAN.introDays * DAY + 60_000);
    assert.equal((await runBilling()).uncertain, 1);
    clock.advance(PLAN.uncertainRetryMs + 1000);
    assert.equal((await runBilling()).renewed, 1);
    assert.equal(charges().length, 1, "one charge request in total");
    assert.equal((await subOf(m.userId)).status, "active");
  });

  test("if the lookup finds nothing, the attempt waits for a person instead of charging again", async () => {
    const m = await member("lost");
    clock.advance(PLAN.introDays * DAY + 60_000);
    await runBilling();
    pp.txns = pp.txns.filter((t) => !t.more_info_1); // PayPlus reports no such charge
    for (let i = 0; i < 26; i++) {
      clock.advance(PLAN.uncertainRetryMs + 1000);
      await runBilling();
    }
    assert.equal(charges().length, 1);
    const [ev] = await sql`SELECT 1 FROM events WHERE name = 'renewal_needs_reconciliation' AND user_id = ${m.userId} LIMIT 1`;
    assert.ok(ev);
  });

  test("a cancelled member is not charged again", async () => {
    const m = await member();
    const b = new Browser(app);
    await signIn(sql, b, m.email);
    assert.equal((await b.post("/api/me/subscription/cancel", {})).status, 200);
    clock.advance(PLAN.introDays * DAY + 60_000);
    await runBilling();
    assert.equal(charges().length, 0);
    assert.equal((await subOf(m.userId)).status, "canceled");
  });

  test("a refund is sent once; if its answer is lost it is flagged, never sent twice", async () => {
    const m = await member();
    const [p] = await sql`SELECT id FROM payments WHERE user_id = ${m.userId} AND status = 'paid'`;
    await sql`UPDATE payments SET auto_refund = true, needs_refund = true WHERE id = ${p.id}`;
    pp.refundFails = true;
    await runBilling();
    await runBilling();
    const refunds = () => pp.calls.filter((c) => c.path === "/Transactions/RefundByTransactionUID");
    assert.equal(refunds().length, 1);
    const [ev] = await sql`SELECT 1 FROM events WHERE name = 'refund_needs_reconciliation' AND props->>'paymentId' = ${p.id}`;
    assert.ok(ev);

    const m2 = await member();
    const [p2] = await sql`SELECT id FROM payments WHERE user_id = ${m2.userId} AND status = 'paid'`;
    await sql`UPDATE payments SET auto_refund = true, needs_refund = true WHERE id = ${p2.id}`;
    pp.refundFails = false;
    assert.equal((await runBilling()).refunded, 1);
    assert.equal((await sql`SELECT status FROM payments WHERE id = ${p2.id}`)[0].status, "refunded");
  });
});

describe("callback signature", () => {
  test("follows the documented HMAC: base64(HMAC-SHA256(body, secret key))", () => {
    const raw = JSON.stringify({ a: 1 });
    const hash = crypto.createHmac("sha256", "s").update(raw).digest("base64");
    assert.equal(payplus.verifyCallbackSignature({ rawBody: raw, headers: { "user-agent": "PayPlus", hash } }, "s"), true);
    assert.equal(payplus.verifyCallbackSignature({ rawBody: raw, headers: { "user-agent": "PayPlus", hash } }, "x"), false);
    assert.equal(payplus.verifyCallbackSignature({ rawBody: raw, headers: { hash } }, "s"), false);
  });
});
