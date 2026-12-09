/**
 * Tranzila adapter against a local stand-in for Tranzila's documented
 * Transactions API (POST /v1/transaction/credit_card/create). The stand-in
 * checks the documented authentication headers, applies DCdisable duplicate
 * protection and models approvals, declines, lost answers and credits.
 * Nothing here reaches Tranzila.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, beforeEach, describe, test } from "node:test";
import { PLAN } from "../src/billing/plan.js";
import { Browser, setup, teardown } from "./helpers.js";
import { sheet } from "./fixtures.js";

const APP_KEY = "test-app-key";
const SECRET = "test-api-secret";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ---- Stand-in for Tranzila's API -------------------------------------------
const stub = {
  calls: [],
  byDcdisable: new Map(), // value -> transaction
  credited: new Set(),
  nextTxn: 9000,
  reset() {
    this.calls = [];
    this.byDcdisable.clear();
    this.credited.clear();
  },
};

function checkAuth(headers) {
  const time = headers["x-tranzila-api-request-time"];
  const nonce = headers["x-tranzila-api-nonce"];
  if (headers["x-tranzila-api-app-key"] !== APP_KEY || !time || !nonce) return false;
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const expected = crypto.createHmac("sha256", SECRET + time + nonce).update(APP_KEY).digest("hex");
  return headers["x-tranzila-api-access-token"] === expected;
}

const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const send = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (req.method !== "POST" || req.url !== "/v1/transaction/credit_card/create") return send(404, {});
  if (!checkAuth(req.headers)) return send(401, { error_code: 20000, message: "Authentication failed" });
  const body = JSON.parse(raw);
  stub.calls.push(body);
  const dc = body.user_defined_fields?.find((f) => f.name === "DCdisable")?.value;
  if (!body.terminal_name || !body.card_number || !body.expire_month || !body.expire_year) {
    return send(400, { error_code: 20003, message: "Invalid schema" });
  }
  if (body.txn_type === "credit") {
    const original = [...stub.byDcdisable.values()].find((t) => t.transaction_id === body.reference_txn_id);
    if (!original || original.auth_number !== body.authorization_number) {
      return send(200, { error_code: 23001, message: "Invalid authorization number" });
    }
    if (stub.credited.has(body.reference_txn_id)) return send(200, { error_code: 23002, message: "Already credited" });
    stub.credited.add(body.reference_txn_id);
    return send(200, { error_code: 0, message: "success", transaction_result: { processor_response_code: "000", transaction_id: (stub.nextTxn += 1), auth_number: "777777" } });
  }
  // DCdisable: a value already approved in the last 24 h is refused. (The
  // real error for this is not documented; any error without a processor
  // answer is treated as "outcome unknown" by the adapter.)
  if (dc && stub.byDcdisable.has(dc)) {
    return send(200, { error_code: 22100, message: "This payment has already been made, please contact the business" });
  }
  if (body.card_number === "tok_decline") {
    return send(200, { error_code: 0, message: "success", transaction_result: { processor_response_code: "004" } });
  }
  const txn = { transaction_id: (stub.nextTxn += 1), auth_number: `A${stub.nextTxn}`, processor_response_code: "000", sum: body.items[0].unit_price };
  if (dc) stub.byDcdisable.set(dc, txn);
  if (body.card_number === "tok_lost") return res.destroy(); // charged, answer lost
  return send(200, { error_code: 0, message: "success", transaction_result: txn });
});

// ---- App --------------------------------------------------------------------
let sql;
let app;
let clock;
let runBilling;
let config;
let tz;

before(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  Object.assign(process.env, {
    TRANZILA_TERMINAL: "testterminal",
    TRANZILA_APP_KEY: APP_KEY,
    TRANZILA_SECRET: SECRET,
    TRANZILA_API_BASE: `http://127.0.0.1:${server.address().port}`,
    TRANZILA_DIRECT_BASE: "https://directng.example.test",
  });
  ({ sql, app } = await setup());
  ({ clock } = await import("../src/clock.js"));
  ({ runBilling } = await import("../src/billing/subscriptions.js"));
  ({ config } = await import("../src/config.js"));
  tz = await import("../src/payments/tranzila.js");
  config.paymentProvider = "tranzila";
});
after(async () => {
  config.paymentProvider = "mock";
  server.close();
  await teardown();
});
beforeEach(() => {
  clock.reset();
  stub.reset();
});

const consent = { accepted: true, termsVersion: PLAN.termsVersion };

/** A visitor takes the (legacy, test-only) quiz, gives an email and opens checkout. */
async function checkout(lang = "en") {
  const b = new Browser(app);
  const email = `tz-${crypto.randomBytes(4).toString("hex")}@example.test`;
  const { json } = await b.post("/api/me/quiz-attempts", { answers: sheet() });
  await b.post(`/api/me/quiz-attempts/${json.id}/email`, { email });
  const co = await b.post("/api/checkout", { attemptId: json.id, lang, consent });
  assert.equal(co.status, 200, JSON.stringify(co.json));
  return { b, email, ref: co.json.ref, redirect: co.json.redirect };
}

/** Tranzila sending the buyer back to the success URL with the hosted page's fields. */
function callback(ref, fields, path = "return") {
  return app.request(`/api/payments/tranzila/${path}?ref=${ref}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

const card = (token = "tok_ok") => ({ Response: "000", TranzilaTK: token, expmonth: "07", expyear: "29" });
const checkoutRow = async (ref) => (await sql`SELECT * FROM checkouts WHERE ref = ${ref}`)[0];

describe("authentication", () => {
  test("headers follow the documented HMAC: key = secret + time + nonce, message = app key", () => {
    const h = tz.authHeaders({ appKey: "k", secret: "s" }, 1700000000);
    assert.equal(h["X-tranzila-api-request-time"], "1700000000");
    assert.equal(h["X-tranzila-api-nonce"].length, 80);
    const expected = crypto.createHmac("sha256", `s1700000000${h["X-tranzila-api-nonce"]}`).update("k").digest("hex");
    assert.equal(h["X-tranzila-api-access-token"], expected);
    assert.notEqual(tz.authHeaders({ appKey: "k", secret: "s" }, 1700000000)["X-tranzila-api-nonce"], h["X-tranzila-api-nonce"]);
  });
});

describe("checkout", () => {
  test("the hosted page only creates a token; its fields carry the amount, language and return URLs", async () => {
    const { ref, redirect } = await checkout("he");
    assert.equal(redirect.method, "POST");
    assert.equal(redirect.url, "https://directng.example.test/testterminal/iframenew.php");
    assert.equal(redirect.fields.tranmode, "K");
    assert.equal(redirect.fields.currency, "1");
    assert.equal(redirect.fields.sum, "3.00");
    assert.equal(redirect.fields.lang, "il");
    assert.match(redirect.fields.success_url_address, new RegExp(`/api/payments/tranzila/return\\?ref=${ref}$`));
    assert.match(redirect.fields.fail_url_address, /failed=1$/);
    assert.equal(stub.calls.length, 0, "nothing is charged before the buyer returns");
  });

  test("the server charges the checkout amount with the token, then the checkout is paid", async () => {
    const { ref } = await checkout();
    const res = await callback(ref, card());
    assert.equal(res.status, 303);
    assert.match(res.headers.get("location"), new RegExp(`/checkout/return\\?ref=${ref}$`));
    assert.equal(stub.calls.length, 1);
    const call = stub.calls[0];
    assert.equal(call.txn_type, "debit");
    assert.equal(call.card_number, "tok_ok");
    assert.equal(call.expire_month, 7);
    assert.equal(call.expire_year, 2029);
    assert.equal(call.items[0].unit_price, 3);
    assert.deepEqual(call.user_defined_fields, [{ name: "DCdisable", value: `checkout:${ref}` }]);
    const row = await checkoutRow(ref);
    assert.equal(row.status, "paid");
    const [sub] = await sql`SELECT * FROM subscriptions WHERE user_id = ${row.user_id}`;
    assert.equal(sub.provider, "tranzila");
    assert.equal(sub.provider_ref, "tzk1|tok_ok|7|2029");
  });

  test("the return URL and the notification arriving together charge once", async () => {
    const { ref } = await checkout();
    const [a, b] = await Promise.all([callback(ref, card()), callback(ref, card(), "notify")]);
    assert.ok([a.status, b.status].includes(303));
    await callback(ref, card(), "notify");
    const charges = stub.calls.filter((c) => c.txn_type === "debit");
    assert.ok(charges.length <= 2, "at most a deduplicated second attempt");
    assert.equal(stub.byDcdisable.size, 1, "Tranzila approved one charge");
    const pays = await sql`SELECT * FROM payments WHERE checkout_id = (SELECT id FROM checkouts WHERE ref = ${ref}) AND status = 'paid'`;
    assert.equal(pays.length, 1);
  });

  test("a declined card leaves the checkout failed and grants nothing", async () => {
    const { ref } = await checkout();
    await callback(ref, card("tok_decline"));
    const row = await checkoutRow(ref);
    assert.equal(row.status, "failed");
    const [p] = await sql`SELECT * FROM payments WHERE checkout_id = ${row.id}`;
    assert.equal(p.failure_reason, "tranzila_004");
  });

  test("callbacks are never trusted: a forged success without a valid token pays nothing", async () => {
    const { ref } = await checkout();
    await callback(ref, { Response: "000", sum: "3.00", index: "123" }); // no token
    await callback(ref, { Response: "000", TranzilaTK: "tok_decline", expmonth: "1", expyear: "30" });
    assert.notEqual((await checkoutRow(ref)).status, "paid");
    const bad = await callback("IQ-ZZZZZZZZ", card());
    assert.equal(bad.status, 400);
    assert.equal(stub.calls.length, 1, "only the real token attempt reached the API");
  });

  test("a hosted-page failure charges nothing and leaves the checkout open", async () => {
    const { ref } = await checkout();
    const res = await app.request(`/api/payments/tranzila/return?ref=${ref}&failed=1`);
    assert.equal(res.status, 303);
    assert.equal(stub.calls.length, 0);
    assert.equal((await checkoutRow(ref)).status, "pending");
  });

  test("a token without expiry can't be charged; nothing is sent to Tranzila", async () => {
    const { ref } = await checkout();
    await callback(ref, { Response: "000", TranzilaTK: "tok_ok" });
    assert.equal(stub.calls.length, 0);
    const row = await checkoutRow(ref);
    assert.equal(row.status, "failed");
  });

  test("a charge whose answer is lost is recorded for reconciliation, never marked paid or failed", async () => {
    const { ref } = await checkout();
    const res = await callback(ref, card("tok_lost"), "notify");
    assert.equal(res.status, 502);
    assert.equal((await checkoutRow(ref)).status, "pending");
    const [ev] = await sql`SELECT props FROM events WHERE name = 'payment_outcome_unknown' AND props->>'ref' = ${ref}`;
    assert.ok(ev);
    // A repeated callback re-sends the same DCdisable: Tranzila refuses the duplicate.
    await callback(ref, card("tok_lost"), "notify");
    assert.equal(stub.byDcdisable.size, 1, "never charged twice");
  });
});

describe("renewals and refunds", () => {
  // Each test looks at one member: earlier members' renewals are taken out of the way.
  beforeEach(() => sql`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL`);

  async function paidMember(token = "tok_ok") {
    const { ref } = await checkout();
    await callback(ref, card(token));
    const row = await checkoutRow(ref);
    stub.calls = []; // keep Tranzila's record of the first charge
    return row.user_id;
  }

  test("the first renewal charges 60.00 with the saved token and a renewal DCdisable", async () => {
    const userId = await paidMember();
    clock.advance(PLAN.introDays * DAY + HOUR);
    const summary = await runBilling();
    assert.equal(summary.renewed, 1);
    assert.equal(stub.calls.length, 1);
    assert.equal(stub.calls[0].items[0].unit_price, 60);
    assert.match(stub.calls[0].user_defined_fields[0].value, /^renewal:/);
    const [sub] = await sql`SELECT status FROM subscriptions WHERE user_id = ${userId}`;
    assert.equal(sub.status, "active");
  });

  test("a renewal with a lost answer is retried with the same key, then left for reconciliation", async () => {
    const userId = await paidMember();
    await sql`UPDATE subscriptions SET provider_ref = 'tzk1|tok_lost|7|2029' WHERE user_id = ${userId}`;
    clock.advance(PLAN.introDays * DAY + HOUR);
    assert.equal((await runBilling()).uncertain, 1);
    clock.advance(PLAN.uncertainRetryMs + 1000);
    await runBilling(); // same key: Tranzila refuses the duplicate, still unknown
    assert.equal([...stub.byDcdisable.keys()].filter((k) => k.startsWith("renewal:")).length, 1, "one real charge");
    const keys = new Set(stub.calls.map((c) => c.user_defined_fields[0].value));
    assert.equal(keys.size, 1, "every attempt used the same DCdisable");
    clock.advance(tz.IDEMPOTENCY_WINDOW_MS);
    const before = stub.calls.length;
    const summary = await runBilling();
    assert.equal(summary.needsReconciliation, 1);
    assert.equal(stub.calls.length, before, "past the dedupe window nothing is sent again");
  });

  test("a refund credits the original transaction once; a repeated refund is not a second credit", async () => {
    const userId = await paidMember();
    const [p] = await sql`SELECT provider_txn_id, amount_agorot FROM payments WHERE user_id = ${userId} AND status = 'paid'`;
    const provider = tz.makeTranzilaProvider(config.tranzila);
    const args = { providerTxnId: p.provider_txn_id, amountMinor: p.amount_agorot, currency: "ILS", idempotencyKey: "refund:test" };
    const first = await provider.refundPayment(args);
    assert.equal(first.ok, true);
    const credit = stub.calls.find((c) => c.txn_type === "credit");
    assert.equal(credit.card_number, "tok_ok");
    assert.equal(credit.items[0].unit_price, 3);
    assert.ok(credit.reference_txn_id && credit.authorization_number);
    const second = await provider.refundPayment(args);
    assert.equal(second.ok, true);
    assert.match(second.refundTxnId, /^already_credited:/);
    assert.equal(stub.credited.size, 1);
  });
});
