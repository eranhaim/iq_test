import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { PLAN, addMonths } from "../src/billing/plan.js";
import { Browser, setup, signIn, teardown } from "./helpers.js";
import { sheet } from "./fixtures.js";

const DAY = 24 * 60 * 60 * 1000;
let sql;
let app;
let clock;
let runBilling;
let mock;
let config;

before(async () => {
  ({ sql, app } = await setup());
  ({ clock } = await import("../src/clock.js"));
  ({ runBilling } = await import("../src/billing/subscriptions.js"));
  mock = await import("../src/payments/mock.js");
  ({ config } = await import("../src/config.js"));
});
after(teardown);
beforeEach(() => {
  clock.reset();
  mock.mockControls.reset();
});

const consent = { accepted: true, termsVersion: PLAN.termsVersion };
let emailSeq = 0;
const uniqueEmail = (name) => `${name}-${(emailSeq += 1)}-${crypto.randomBytes(3).toString("hex")}@example.test`;

/** A visitor takes the quiz and gives an email. */
async function quizTaker(email = uniqueEmail("buyer"), answers = sheet()) {
  const b = new Browser(app);
  const { json } = await b.post("/api/me/quiz-attempts", { answers });
  await b.post(`/api/me/quiz-attempts/${json.id}/email`, { email });
  return { b, attemptId: json.id, email };
}

async function startCheckout(b, attemptId, extra = {}) {
  return b.post("/api/checkout", { attemptId, lang: "en", consent, ...extra });
}

/** Goes through the mock provider's hosted page like a browser would. */
async function payOnMockPage(b, redirectUrl, outcome = "success") {
  const session = new URL(redirectUrl, "http://x").searchParams.get("session");
  const page = await b.get(redirectUrl);
  assert.equal(page.status, 200);
  assert.match(page.text, /TEST MODE/);
  assert.doesNotMatch(page.text, /card number|cvv/i, "the mock page never asks for card data");
  const res = await app.request("/api/payments/mock/complete", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ session, outcome }).toString(),
  });
  return res;
}

/** Visitor buys: quiz, email, consent, mock payment. */
async function buyer({ outcome = "success", email } = {}) {
  const t = await quizTaker(email);
  const co = await startCheckout(t.b, t.attemptId);
  assert.equal(co.status, 200, JSON.stringify(co.json));
  const res = await payOnMockPage(t.b, co.json.redirect.url, outcome);
  const [user] = await sql`SELECT id FROM users WHERE lower(email) = ${t.email.toLowerCase()}`;
  return { ...t, ref: co.json.ref, redirectStatus: res.status, location: res.headers.get("location"), userId: user?.id };
}

/** Signs a browser in as an existing user. */
async function signedIn(email) {
  const b = new Browser(app);
  const user = await signIn(sql, b, email);
  return { b, user };
}

const sub = async (userId) => (await sql`SELECT * FROM subscriptions WHERE user_id = ${userId}`)[0];
const paymentsOf = (userId) => sql`SELECT * FROM payments WHERE user_id = ${userId} ORDER BY created_at, id`;
const emailsTo = (email) => sql`SELECT template FROM email_outbox WHERE lower(to_email) = ${email.toLowerCase()} ORDER BY id`;
const notify = (event) => {
  const { rawBody, headers } = mock.signedNotification(event);
  return app.request("/api/payments/mock/notify", { method: "POST", headers, body: rawBody });
};
const advance = (ms) => clock.advance(ms);

describe("checkout", () => {
  test("requires explicit consent for the current terms", async () => {
    const { b, attemptId } = await quizTaker();
    for (const body of [{}, { consent: { accepted: false, termsVersion: PLAN.termsVersion } }, { consent: { accepted: true, termsVersion: "old" } }, { consent: { accepted: "yes", termsVersion: PLAN.termsVersion } }]) {
      const res = await b.post("/api/checkout", { attemptId, lang: "en", ...body });
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.json.error, "consent_required");
    }
  });

  test("prices come from the server and the consent is recorded", async () => {
    const { b, attemptId } = await quizTaker();
    const res = await startCheckout(b, attemptId, { amountMinor: 1, renewalMinor: 1, currency: "USD" });
    assert.equal(res.status, 200);
    assert.match(res.json.redirect.url, /^\/api\/payments\/mock\/checkout\?session=/);
    const [row] = await sql`SELECT * FROM checkouts WHERE ref = ${res.json.ref}`;
    assert.equal(row.amount_minor, 300);
    assert.equal(row.renewal_amount_minor, 6000);
    assert.equal(row.currency, "ILS");
    assert.equal(row.status, "pending");
    assert.equal(row.consent_version, PLAN.termsVersion);
    assert.match(row.consent_text, /ILS 3\.00 today.*ILS 60\.00/s);
    assert.ok(row.consent_at);
  });

  test("a double click reuses the open checkout", async () => {
    const { b, attemptId } = await quizTaker();
    const one = await startCheckout(b, attemptId);
    const two = await startCheckout(b, attemptId);
    assert.equal(one.json.ref, two.json.ref);
  });

  test("needs an email and an attempt of this browser", async () => {
    const b = new Browser(app);
    const { json } = await b.post("/api/me/quiz-attempts", { answers: sheet() });
    assert.equal((await startCheckout(b, json.id)).json.error, "email_required");
    const other = new Browser(app);
    assert.equal((await startCheckout(other, json.id)).status, 400);
  });

  test("a current member is not sold a second subscription", async () => {
    const first = await buyer();
    const again = await quizTaker(first.email);
    const res = await startCheckout(again.b, again.attemptId);
    assert.equal(res.status, 409);
    assert.equal(res.json.error, "already_member");
  });
});

describe("initial payment", () => {
  test("a verified payment unlocks the result and starts 7 days of premium", async () => {
    const before = clock.now();
    const p = await buyer();
    assert.equal(p.redirectStatus, 303);
    assert.equal(p.location, `http://localhost:8000/checkout/return?ref=${p.ref}`);

    const [checkout] = await sql`SELECT status, user_id FROM checkouts WHERE ref = ${p.ref}`;
    assert.equal(checkout.status, "paid");
    const s = await sub(p.userId);
    assert.equal(s.status, "trialing");
    const days = (s.current_period_end - before) / DAY;
    assert.ok(days >= 7 && days < 7.01, `trial is 7 days, got ${days}`);
    assert.equal(+s.next_charge_at, +s.current_period_end);
    assert.equal(s.renewal_amount_minor, 6000);
    const [attempt] = await sql`SELECT user_id, unlocked_at FROM quiz_attempts WHERE id = ${p.attemptId}`;
    assert.equal(attempt.user_id, p.userId);
    assert.ok(attempt.unlocked_at);
    const pays = await paymentsOf(p.userId);
    assert.deepEqual(pays.map((x) => [x.kind, x.status, x.amount_agorot, x.currency]), [["initial", "paid", 300, "ILS"]]);
    assert.deepEqual((await emailsTo(p.email)).map((e) => e.template), ["payment_confirmation"]);

    const status = await p.b.get(`/api/checkout/${p.ref}`);
    assert.equal(status.json.status, "paid");
    assert.equal(status.json.signedInAsBuyer, false);
  });

  test("the buyer sees the result after signing in, on any device", async () => {
    const p = await buyer();
    const { b } = await signedIn(p.email);
    const me = await b.get("/api/me");
    assert.equal(me.json.isMember, true);
    assert.equal(me.json.subscription.state, "trialing");
    assert.equal(me.json.latestResult.iq, 150);
    assert.equal(me.json.latestResult.purchased, true);
  });

  test("a declined payment unlocks nothing", async () => {
    const p = await buyer({ outcome: "decline" });
    const [checkout] = await sql`SELECT status FROM checkouts WHERE ref = ${p.ref}`;
    assert.equal(checkout.status, "failed");
    assert.equal(p.userId, undefined, "no account is created for a failed payment");
    const [attempt] = await sql`SELECT unlocked_at FROM quiz_attempts WHERE id = ${p.attemptId}`;
    assert.equal(attempt.unlocked_at, null);
    assert.equal((await p.b.get(`/api/checkout/${p.ref}`)).json.status, "failed");
  });

  test("coming back from the payment page without a verified payment grants nothing", async () => {
    const { b, attemptId, email } = await quizTaker();
    const co = await startCheckout(b, attemptId);
    // The provider redirect is just a URL: anyone can open it.
    const status = await b.get(`/api/checkout/${co.json.ref}?status=paid&paid=1`);
    assert.equal(status.json.status, "pending");
    const { b: signed } = await signedIn(email);
    const me = await signed.get("/api/me");
    assert.equal(me.json.isMember, false);
    assert.equal(me.json.latestResult, null);
  });

  test("forged notifications are refused and stored nowhere", async () => {
    const { b, attemptId } = await quizTaker();
    const co = await startCheckout(b, attemptId);
    const event = { type: "payment_succeeded", providerTxnId: "forged-1", ref: co.json.ref, amountMinor: 300, currency: "ILS", paymentMethodToken: "mocktok_ok_x" };
    const unsigned = await app.request("/api/payments/mock/notify", {
      method: "POST",
      headers: { "x-mock-signature": "nope" },
      body: JSON.stringify(event),
    });
    assert.equal(unsigned.status, 400);
    const { rawBody, headers } = mock.signedNotification(event);
    const tampered = await app.request("/api/payments/mock/notify", {
      method: "POST",
      headers,
      body: rawBody.replace('"amountMinor":300', '"amountMinor":301'),
    });
    assert.equal(tampered.status, 400);
    const rows = await sql`SELECT 1 FROM payments WHERE provider_txn_id = 'forged-1'`;
    assert.equal(rows.length, 0);
    const [checkout] = await sql`SELECT status FROM checkouts WHERE ref = ${co.json.ref}`;
    assert.equal(checkout.status, "pending");
  });

  test("a wrong amount or currency is rejected", async () => {
    for (const [amountMinor, currency, reason] of [[100, "ILS", "amount_mismatch"], [6000, "ILS", "amount_mismatch"], [300, "USD", "currency_mismatch"]]) {
      const { b, attemptId } = await quizTaker();
      const co = await startCheckout(b, attemptId);
      const txn = `wrong-${crypto.randomUUID()}`;
      const res = await notify({ type: "payment_succeeded", providerTxnId: txn, ref: co.json.ref, amountMinor, currency, paymentMethodToken: "mocktok_ok_y" });
      assert.equal(res.status, 200);
      const [payment] = await sql`SELECT status, failure_reason FROM payments WHERE provider_txn_id = ${txn}`;
      assert.deepEqual(payment, { status: "rejected", failure_reason: reason });
      const [checkout] = await sql`SELECT status, user_id FROM checkouts WHERE ref = ${co.json.ref}`;
      assert.deepEqual(checkout, { status: "pending", user_id: null });
      const [attempt] = await sql`SELECT unlocked_at FROM quiz_attempts WHERE id = ${attemptId}`;
      assert.equal(attempt.unlocked_at, null);
    }
  });

  test("an unknown checkout reference is rejected", async () => {
    const res = await notify({ type: "payment_succeeded", providerTxnId: "nobody-1", ref: "IQ-AAAAAAAA", amountMinor: 300, currency: "ILS" });
    assert.equal((await res.json()).result, "rejected");
  });

  test("duplicate notifications, even simultaneous ones, are applied once", async () => {
    const { b, attemptId, email } = await quizTaker();
    const co = await startCheckout(b, attemptId);
    const event = { type: "payment_succeeded", providerTxnId: "dup-1", ref: co.json.ref, amountMinor: 300, currency: "ILS", paymentMethodToken: "mocktok_ok_dup" };
    const results = await Promise.all([notify(event), notify(event), notify(event)]);
    assert.ok(results.every((r) => r.status === 200));
    await notify(event); // and once more, later
    const [user] = await sql`SELECT id FROM users WHERE lower(email) = ${email}`;
    assert.equal((await paymentsOf(user.id)).length, 1);
    assert.equal((await sql`SELECT 1 FROM subscriptions WHERE user_id = ${user.id}`).length, 1);
    assert.deepEqual((await emailsTo(email)).map((e) => e.template), ["payment_confirmation"]);
  });

  test("a second, different payment for a paid checkout is flagged for refund", async () => {
    const p = await buyer();
    const before = await sub(p.userId);
    await notify({ type: "payment_succeeded", providerTxnId: "second-charge", ref: p.ref, amountMinor: 300, currency: "ILS", paymentMethodToken: "mocktok_ok_z" });
    const [payment] = await sql`SELECT status, needs_refund FROM payments WHERE provider_txn_id = 'second-charge'`;
    assert.deepEqual(payment, { status: "paid", needs_refund: true });
    const after = await sub(p.userId);
    assert.equal(+after.current_period_end, +before.current_period_end, "no second trial");
  });

  test("a delayed notification counts the 7 days from verification", async () => {
    const { b, attemptId, email } = await quizTaker();
    const co = await startCheckout(b, attemptId);
    await notify({ type: "payment_failed", providerTxnId: "late-fail", ref: co.json.ref, amountMinor: 300, currency: "ILS", failureReason: "timeout" });
    advance(3 * 60 * 60 * 1000); // the success arrives 3 hours later
    const verifiedAt = clock.now();
    await notify({ type: "payment_succeeded", providerTxnId: "late-ok", ref: co.json.ref, amountMinor: 300, currency: "ILS", paymentMethodToken: "mocktok_ok_late" });
    const [user] = await sql`SELECT id FROM users WHERE lower(email) = ${email}`;
    const s = await sub(user.id);
    const days = (s.current_period_end - verifiedAt) / DAY;
    assert.ok(days >= 7 && days < 7.01);
    assert.equal(s.status, "trialing");
  });
});

describe("subscription lifecycle", () => {
  // runBilling works on every subscription, so earlier tests' members would be
  // counted too. Each test here starts with no other billable subscription.
  beforeEach(async () => {
    await sql`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL,
              cancel_at_period_end = false, current_period_end = now() - interval '1 day'`;
  });

  test("reminder, first renewal at 60 ILS, then monthly renewals", async () => {
    const p = await buyer();
    const start = await sub(p.userId);

    advance(3 * DAY);
    assert.equal((await runBilling()).reminders, 0, "too early for the reminder");
    advance(1.5 * DAY); // 2.5 days before the first charge
    assert.equal((await runBilling()).reminders, 1);
    assert.equal((await runBilling()).reminders, 0, "only one reminder");
    assert.deepEqual((await emailsTo(p.email)).map((e) => e.template), ["payment_confirmation", "renewal_reminder"]);

    advance(2.6 * DAY); // day 7.1: first renewal is due
    const first = await runBilling();
    assert.equal(first.renewed, 1);
    let s = await sub(p.userId);
    assert.equal(s.status, "active");
    assert.equal(+s.current_period_end, +addMonths(start.anchor_at, 1));

    for (let month = 2; month <= 3; month += 1) {
      clock.reset();
      advance(s.next_charge_at - clock.now() + 60_000);
      assert.equal((await runBilling()).renewed, 1);
      assert.equal((await runBilling()).renewed, 0, "running again charges nothing");
      s = await sub(p.userId);
      assert.equal(s.renewal_count, month);
      assert.equal(+s.current_period_end, +addMonths(start.anchor_at, month));
    }
    const pays = await paymentsOf(p.userId);
    assert.deepEqual(
      pays.map((x) => [x.kind, x.amount_agorot, x.status]),
      [["initial", 300, "paid"], ["renewal", 6000, "paid"], ["renewal", 6000, "paid"], ["renewal", 6000, "paid"]],
    );
    assert.equal(mock.mockControls.chargeCount(), 3);

    const { b } = await signedIn(p.email);
    const history = await b.get("/api/me/payments");
    assert.equal(history.json.payments.length, 4);
    assert.equal((await b.get("/api/me")).json.subscription.state, "active");
  });

  test("the 7-day access ends when the first renewal fails; the purchased result stays", async () => {
    const p = await buyer({ outcome: "success_renewals_fail" });
    const { b } = await signedIn(p.email);
    advance(7 * DAY + 60_000);
    const run = await runBilling();
    assert.equal(run.failed, 1);
    let me = (await b.get("/api/me")).json;
    assert.equal(me.subscription.state, "past_due");
    assert.equal(me.isMember, false, "no premium while past due");
    assert.equal(me.latestResult.iq, 150, "purchased result stays");

    // Retry 1 day later fails again, retry 3 days after that fails: expired.
    advance(1 * DAY + 60_000);
    assert.equal((await runBilling()).failed, 1);
    advance(3 * DAY + 60_000);
    assert.equal((await runBilling()).expired, 1);
    me = (await b.get("/api/me")).json;
    assert.equal(me.subscription.state, "expired");
    assert.equal(me.subscription.nextChargeAt, null);
    assert.equal(me.latestResult.iq, 150);

    advance(60 * DAY);
    await runBilling();
    const renewals = (await paymentsOf(p.userId)).filter((x) => x.kind === "renewal");
    assert.deepEqual(renewals.map((x) => x.status), ["failed", "failed", "failed"], "no charge after expiry");
    const mails = (await emailsTo(p.email)).map((e) => e.template);
    assert.equal(mails.filter((m) => m === "payment_failed").length, 3);
  });

  test("a renewal that succeeds on retry restores access", async () => {
    const p = await buyer();
    const s0 = await sub(p.userId);
    mock.mockControls.setTokenOutcome(s0.provider_ref, "fail");
    advance(7 * DAY + 60_000);
    await runBilling();
    assert.equal((await sub(p.userId)).status, "past_due");
    mock.mockControls.setTokenOutcome(s0.provider_ref, "ok");
    advance(1 * DAY + 60_000);
    assert.equal((await runBilling()).renewed, 1);
    const s = await sub(p.userId);
    assert.equal(s.status, "active");
    assert.equal(s.failed_attempts, 0);
    assert.equal(+s.current_period_end, +addMonths(s0.anchor_at, 1));
  });

  test("an unknown provider outcome is retried with the same idempotency key", async () => {
    const p = await buyer();
    const s0 = await sub(p.userId);
    mock.mockControls.setTokenOutcome(s0.provider_ref, "error");
    advance(7 * DAY + 60_000);
    assert.equal((await runBilling()).uncertain, 1);
    const [pending] = await sql`SELECT status, idempotency_key FROM payments WHERE user_id = ${p.userId} AND kind = 'renewal'`;
    assert.equal(pending.status, "pending");
    mock.mockControls.setTokenOutcome(s0.provider_ref, "ok");
    advance(2 * 60 * 60 * 1000);
    assert.equal((await runBilling()).renewed, 1);
    const renewals = await sql`SELECT status, idempotency_key FROM payments WHERE user_id = ${p.userId} AND kind = 'renewal'`;
    assert.deepEqual([...renewals], [{ status: "paid", idempotency_key: pending.idempotency_key }]);
  });

  test("cancelling before the first renewal: access to day 7, then no charge, result kept", async () => {
    const p = await buyer();
    const { b } = await signedIn(p.email);
    advance(2 * DAY);
    const res = await b.post("/api/me/subscription/cancel", {});
    assert.equal(res.status, 200);
    assert.equal(res.json.subscription.state, "canceling");
    assert.equal(res.json.subscription.nextChargeAt, null);
    const again = await b.post("/api/me/subscription/cancel", {});
    assert.equal(again.json.alreadyCanceled, true);

    let me = (await b.get("/api/me")).json;
    assert.equal(me.isMember, true, "premium continues until the paid period ends");

    advance(6 * DAY);
    const run = await runBilling();
    assert.equal(run.renewed + run.failed, 0);
    assert.equal(run.ended, 1);
    me = (await b.get("/api/me")).json;
    assert.equal(me.subscription.state, "canceled");
    assert.equal(me.isMember, false);
    assert.equal(me.latestResult.iq, 150, "purchased result stays after cancellation");
    assert.equal(mock.mockControls.chargeCount(), 0);
    const mails = (await emailsTo(p.email)).map((e) => e.template);
    assert.deepEqual(mails, ["payment_confirmation", "cancellation_confirmation", "subscription_expired"], "no reminder after cancelling; an expiry notice at the end");

    advance(90 * DAY);
    await runBilling();
    assert.equal((await paymentsOf(p.userId)).length, 1, "only the 3 ILS");
  });

  test("cancelling while past due ends it immediately with no more retries", async () => {
    const p = await buyer({ outcome: "success_renewals_fail" });
    const { b } = await signedIn(p.email);
    advance(7 * DAY + 60_000);
    await runBilling();
    const res = await b.post("/api/me/subscription/cancel", {});
    assert.equal(res.json.subscription.state, "canceled");
    advance(10 * DAY);
    await runBilling();
    assert.equal((await paymentsOf(p.userId)).filter((x) => x.kind === "renewal").length, 1);
  });

  test("cancellation and renewal at the same moment never double-charge or charge after cancel", async () => {
    const buyers = [];
    for (let i = 0; i < 6; i += 1) {
      const p = await buyer();
      buyers.push({ ...p, ...(await signedIn(p.email)) });
    }
    advance(7 * DAY + 60_000);
    await Promise.all([
      runBilling(),
      ...buyers.map((p) => p.b.post("/api/me/subscription/cancel", {})),
      runBilling(),
    ]);
    for (const p of buyers) {
      const s = await sub(p.userId);
      const renewals = (await paymentsOf(p.userId)).filter((x) => x.kind === "renewal");
      assert.ok(renewals.length <= 1, "at most one charge");
      assert.ok(s.cancel_at_period_end || s.status === "canceled", "cancellation stuck");
      assert.equal(s.next_charge_at, null);
      if (renewals.length === 1 && renewals[0].status === "paid" && !renewals[0].needs_refund) {
        // Kept only if it was settled before the cancellation was confirmed.
        assert.ok(renewals[0].updated_at <= s.canceled_at, "a charge settled after cancel was kept");
        assert.equal(s.status, "active");
        assert.ok(s.current_period_end > clock.now());
      }
    }
    // Charges that raced a cancellation are refunded by the next run.
    await runBilling();
    for (const p of buyers) {
      const kept = (await paymentsOf(p.userId)).filter((x) => x.kind === "renewal" && x.needs_refund);
      assert.equal(kept.length, 0, "refund pending");
    }
    const chargesBefore = mock.mockControls.chargeCount();
    advance(70 * DAY);
    await runBilling();
    assert.equal(mock.mockControls.chargeCount(), chargesBefore, "nothing charged after cancellation");
  });

  test("a free manual membership is never charged", async () => {
    const { b, user } = await signedIn(uniqueEmail("comp"));
    const admin = new Browser(app);
    await signIn(sql, admin, "admin@example.test", "admin");
    await admin.post(`/api/admin/users/${user.id}/subscription`, { action: "grant", days: 30 });
    assert.equal((await b.get("/api/me")).json.isMember, true);
    advance(31 * DAY);
    const run = await runBilling();
    assert.equal(run.renewed + run.failed, 0);
    const me = (await b.get("/api/me")).json;
    assert.equal(me.isMember, false);
    assert.equal(me.subscription.state, "expired");
  });
});

describe("no locks across provider calls", () => {
  beforeEach(async () => {
    await sql`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL,
              cancel_at_period_end = false, current_period_end = now() - interval '1 day'`;
  });

  test("a member can cancel while their renewal is at the provider; that charge is refunded", async () => {
    const p = await buyer();
    const { b } = await signedIn(p.email);
    let cancelResponse;
    mock.mockControls.setChargeHook(async () => {
      // If billing held the subscription lock here, this request would block forever.
      cancelResponse = await b.post("/api/me/subscription/cancel", {});
    });
    advance(7 * DAY + 60_000);
    const run = await runBilling();
    assert.equal(cancelResponse.status, 200);
    assert.equal(cancelResponse.json.chargeInProgress, true);
    assert.equal(run.renewed, 0, "no new period after a confirmed cancellation");
    assert.equal(run.refunded, 1);
    const [renewal] = (await paymentsOf(p.userId)).filter((x) => x.kind === "renewal");
    assert.equal(renewal.status, "refunded");
    assert.equal(mock.mockControls.refundCount(), 1);
    const s = await sub(p.userId);
    assert.equal(s.renewal_count, 0);
    assert.equal(s.charging_payment_id, null);
    assert.ok((await emailsTo(p.email)).some((e) => e.template === "refund_issued"));
    assert.equal((await b.get("/api/me")).json.isMember, false, "the intro period is over");
  });

  test("an unknown outcome after cancelling is looked up, never charged again", async () => {
    const p = await buyer();
    const { b } = await signedIn(p.email);
    mock.mockControls.setChargeHook(async () => "lose_response");
    advance(7 * DAY + 60_000);
    assert.equal((await runBilling()).uncertain, 1);
    mock.mockControls.setChargeHook(null);
    await b.post("/api/me/subscription/cancel", {});
    const charges = mock.mockControls.chargeCount();
    advance(2 * 60 * 60 * 1000);
    const run = await runBilling();
    assert.equal(run.reconciled, 1);
    assert.equal(run.refunded, 1, "the charge that went through is refunded");
    assert.equal(mock.mockControls.chargeCount(), charges, "no new charge attempt");
    const renewals = (await paymentsOf(p.userId)).filter((x) => x.kind === "renewal");
    assert.deepEqual(renewals.map((x) => x.status), ["refunded"]);
  });

  test("a refund the provider can't take now is retried", async () => {
    const p = await buyer();
    const { b } = await signedIn(p.email);
    mock.mockControls.setChargeHook(async () => {
      await b.post("/api/me/subscription/cancel", {});
      mock.mockControls.failNextRefund();
    });
    advance(7 * DAY + 60_000);
    assert.equal((await runBilling()).refunded, 0);
    assert.equal((await runBilling()).refunded, 1);
    assert.equal((await runBilling()).refunded, 0, "refunded once");
    assert.equal(mock.mockControls.refundCount(), 1);
  });
});

describe("provider-managed subscriptions", () => {
  beforeEach(async () => {
    await sql`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL,
              cancel_at_period_end = false, current_period_end = now() - interval '1 day'`;
  });

  const managedNotify = (event) => {
    const { rawBody, headers } = mock.signedNotification(event);
    return app.request("/api/payments/mock_managed/notify", { method: "POST", headers, body: rawBody });
  };
  const renewal = (s, extra = {}) =>
    managedNotify({
      type: "subscription_renewed",
      providerSubscriptionId: s.provider_subscription_id,
      providerTxnId: `mm_${crypto.randomBytes(6).toString("hex")}`,
      amountMinor: 6000,
      currency: "ILS",
      ...extra,
    });

  /** Buys through the provider that runs the subscription itself. */
  async function managedBuyer() {
    const previous = config.paymentProvider;
    config.paymentProvider = "mock_managed";
    try {
      const p = await buyer();
      return { ...p, ...(await signedIn(p.email)) };
    } finally {
      config.paymentProvider = previous;
    }
  }

  test("checkout creates a provider subscription; our job never charges it", async () => {
    const p = await managedBuyer();
    const s = await sub(p.userId);
    assert.equal(s.billing_mode, "provider");
    assert.match(s.provider_subscription_id, /^mocksub_/);
    assert.equal(s.provider_ref, null, "no card token is kept");
    advance(7 * DAY + 60_000);
    const run = await runBilling();
    assert.equal(run.renewed + run.failed + run.uncertain, 0);
    assert.equal(mock.mockControls.chargeCount(), 0);
  });

  test("renewal notifications extend the period; duplicates and wrong amounts don't", async () => {
    const p = await managedBuyer();
    const s0 = await sub(p.userId);
    advance(7 * DAY);
    const txn = "mm_fixed_txn_1";
    assert.equal((await renewal(s0, { providerTxnId: txn })).status, 200);
    assert.equal((await (await renewal(s0, { providerTxnId: txn })).json()).result, "duplicate_notification");
    assert.equal((await (await renewal(s0, { amountMinor: 100 })).json()).result, "rejected");
    const s = await sub(p.userId);
    assert.equal(s.status, "active");
    assert.equal(s.renewal_count, 1);
    assert.equal(+s.current_period_end, +addMonths(s0.anchor_at, 1));
    assert.equal((await p.b.get("/api/me")).json.isMember, true);
  });

  test("cancelling stops the subscription at the provider", async () => {
    const p = await managedBuyer();
    const s0 = await sub(p.userId);
    const res = await p.b.post("/api/me/subscription/cancel", {});
    assert.equal(res.json.subscription.state, "canceling");
    assert.equal(mock.mockControls.managedSubscription(s0.provider_subscription_id), "canceled");
    assert.equal((await sub(p.userId)).provider_cancel_pending, false);
  });

  test("a provider-side cancel that fails is retried by the billing job", async () => {
    const p = await managedBuyer();
    const s0 = await sub(p.userId);
    mock.mockControls.failNextCancel();
    await p.b.post("/api/me/subscription/cancel", {});
    assert.equal((await sub(p.userId)).provider_cancel_pending, true);
    assert.equal(mock.mockControls.managedSubscription(s0.provider_subscription_id), "active");
    assert.equal((await runBilling()).providerCancels, 1);
    assert.equal(mock.mockControls.managedSubscription(s0.provider_subscription_id), "canceled");
  });

  test("a renewal the provider takes after the member cancelled is refunded", async () => {
    const p = await managedBuyer();
    const s0 = await sub(p.userId);
    await p.b.post("/api/me/subscription/cancel", {});
    advance(7 * DAY);
    const res = await renewal(s0);
    assert.equal((await res.json()).result, "refund_due");
    assert.equal((await runBilling()).refunded, 1);
    const s = await sub(p.userId);
    assert.equal(s.renewal_count, 0);
    assert.equal((await p.b.get("/api/me")).json.isMember, false);
  });

  test("a declined renewal pauses premium; the provider ending it expires it", async () => {
    const p = await managedBuyer();
    const s0 = await sub(p.userId);
    advance(7 * DAY);
    await managedNotify({
      type: "subscription_renewal_failed",
      providerSubscriptionId: s0.provider_subscription_id,
      providerTxnId: "mm_failed_1",
      amountMinor: 6000,
      currency: "ILS",
      failureReason: "card_declined",
    });
    assert.equal((await sub(p.userId)).status, "past_due");
    assert.equal((await p.b.get("/api/me")).json.isMember, false);
    await managedNotify({ type: "subscription_ended", providerSubscriptionId: s0.provider_subscription_id });
    assert.equal((await sub(p.userId)).status, "expired");
  });

  test("notifications for the other mode or with a bad signature are refused", async () => {
    const forged = await app.request("/api/payments/mock_managed/notify", {
      method: "POST",
      headers: { "x-mock-signature": "nope" },
      body: JSON.stringify({ type: "subscription_ended", providerSubscriptionId: "x" }),
    });
    assert.equal(forged.status, 400);
    const wrongMode = await notify({ type: "subscription_ended", providerSubscriptionId: "x" });
    assert.equal(wrongMode.status, 400, "the merchant-mode provider has no subscription events");
  });
});

describe("permissions", () => {
  test("account endpoints need a session; others' checkouts are invisible", async () => {
    const p = await buyer();
    const anon = new Browser(app);
    assert.equal((await anon.post("/api/me/subscription/cancel", {})).status, 401);
    assert.equal((await anon.get("/api/me/payments")).status, 401);
    assert.equal((await anon.get(`/api/checkout/${p.ref}`)).status, 404);

    const { b: other } = await signedIn(uniqueEmail("other"));
    assert.equal((await other.get(`/api/checkout/${p.ref}`)).status, 404);
    assert.equal((await other.post("/api/me/subscription/cancel", {})).status, 404);
    assert.deepEqual((await other.get("/api/me/payments")).json.payments, []);
    assert.equal((await sub(p.userId)).cancel_at_period_end, false, "other users can't cancel it");
  });

  test("an email typed after the quiz does not hand the attempt to that account", async () => {
    // Mallory takes the quiz and types the victim's address.
    const victim = uniqueEmail("victim");
    await quizTaker(victim, sheet({ right: false }));
    // The victim signs in for real (email code) on their own device.
    const b = new Browser(app);
    const code = "123456";
    const hash = crypto.createHmac("sha256", "test-secret").update(`${victim}:${code}`).digest("hex");
    await sql`INSERT INTO login_codes (email, code_hash, expires_at) VALUES (${victim}, ${hash}, now() + interval '5 minutes')`;
    const verify = await b.post("/api/auth/verify", { email: victim, code });
    assert.equal(verify.status, 200);
    const [user] = await sql`SELECT id FROM users WHERE lower(email) = ${victim}`;
    const attempts = await sql`SELECT 1 FROM quiz_attempts WHERE user_id = ${user.id}`;
    assert.equal(attempts.length, 0);
  });

  test("the mock provider is the only one and it signs with its secret", async () => {
    const res = await app.request("/api/payments/stripe/notify", { method: "POST", body: "{}" });
    assert.equal(res.status, 404);
  });
});
