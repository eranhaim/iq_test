/**
 * Emails: every template in every language, and outbox delivery with status
 * tracking, retries and idempotency. Delivery here uses the mock transport
 * only; no email leaves the machine.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { setup, teardown } from "./helpers.js";

let sql;
let clock;
let mailer;
let delivery;

before(async () => {
  ({ sql } = await setup());
  ({ clock } = await import("../src/clock.js"));
  mailer = await import("../src/mailer.js");
  delivery = await import("../src/email/delivery.js");
});
after(teardown);
beforeEach(async () => {
  clock.reset();
  await sql`DELETE FROM email_outbox`;
});

const SAMPLE = {
  amount: { minor: 300, currency: "ILS" },
  renewal: { minor: 6000, currency: "ILS" },
  renewsOn: new Date("2026-12-16T10:00:00Z"),
  periodEnd: new Date("2027-01-16T10:00:00Z"),
  retryOn: new Date("2026-12-17T10:00:00Z"),
  accessUntil: new Date("2027-01-16T10:00:00Z"),
  endedOn: new Date("2027-01-16T10:00:00Z"),
};

describe("templates", () => {
  test("every billing template exists in all five languages and fills every value", async () => {
    for (const template of mailer.TEMPLATE_NAMES) {
      for (const lang of mailer.EMAIL_LANGS) {
        const ok = await mailer.queueEmail(sql, { to: "t@example.test", template, lang, data: SAMPLE, dedupeKey: `${template}:${lang}` });
        assert.ok(ok, `${template}/${lang} queued`);
      }
    }
    const rows = await sql`SELECT template, lang, subject, body FROM email_outbox`;
    assert.equal(rows.length, mailer.TEMPLATE_NAMES.length * 5);
    for (const r of rows) {
      const text = r.subject + r.body;
      assert.doesNotMatch(text, /undefined|NaN|\[object|\{\w+\}/, `${r.template}/${r.lang}`);
      assert.doesNotMatch(text, /\bIQ result\b|תוצאת ה-IQ/, `${r.template}/${r.lang} uses report wording`);
    }
    const he = rows.find((r) => r.template === "payment_confirmation" && r.lang === "he");
    const ru = rows.find((r) => r.template === "payment_confirmation" && r.lang === "ru");
    assert.notEqual(he.body, ru.body, "languages really differ");
  });

  test("the same dedupe key never queues a second email", async () => {
    const args = { to: "d@example.test", template: "renewal_receipt", lang: "es", data: SAMPLE, dedupeKey: "receipt:1" };
    assert.equal(await mailer.queueEmail(sql, args), true);
    assert.equal(await mailer.queueEmail(sql, args), false);
    assert.equal((await sql`SELECT count(*)::int AS n FROM email_outbox`)[0].n, 1);
  });

  test("an unknown language falls back to English; known ones never do", async () => {
    await mailer.queueEmail(sql, { to: "x@example.test", template: "renewal_receipt", lang: "fr", data: SAMPLE, dedupeKey: "fr" });
    await mailer.queueEmail(sql, { to: "x@example.test", template: "renewal_receipt", lang: "it", data: SAMPLE, dedupeKey: "it" });
    const rows = await sql`SELECT dedupe_key, lang FROM email_outbox ORDER BY dedupe_key`;
    assert.deepEqual(rows.map((r) => [r.dedupe_key, r.lang]), [["fr", "en"], ["it", "it"]]);
  });
});

describe("delivery", () => {
  const queue = (key) => mailer.queueEmail(sql, { to: "q@example.test", template: "renewal_receipt", lang: "he", data: SAMPLE, dedupeKey: key });
  const row = async () => (await sql`SELECT * FROM email_outbox LIMIT 1`)[0];

  test("a queued email is not marked sent until the transport accepts it", async () => {
    await queue("a");
    let r = await row();
    assert.equal(r.status, "queued");
    assert.equal(r.sent_at, null);
    const transport = delivery.mockTransport();
    assert.deepEqual(await delivery.deliverDue(sql, transport), { accepted: 1, failed: 0, abandoned: 0 });
    r = await row();
    assert.equal(r.status, "accepted");
    assert.ok(r.sent_at);
    assert.equal(r.provider_message_id, "mock-1");
    assert.equal(transport.sent[0].idempotencyKey, `outbox-${r.id}`);
    assert.deepEqual(await delivery.deliverDue(sql, transport), { accepted: 0, failed: 0, abandoned: 0 }, "never sent twice");
  });

  test("a failure is retried with backoff, then accepted", async () => {
    await queue("b");
    const transport = delivery.mockTransport();
    transport.failNext(1);
    await delivery.deliverDue(sql, transport);
    let r = await row();
    assert.equal(r.status, "failed");
    assert.equal(r.attempts, 1);
    assert.match(r.last_error, /simulated failure/);
    assert.deepEqual(await delivery.deliverDue(sql, transport), { accepted: 0, failed: 0, abandoned: 0 }, "not before the backoff");
    clock.advance(delivery.BACKOFF_MS[0] + 1000);
    await delivery.deliverDue(sql, transport);
    r = await row();
    assert.equal(r.status, "accepted");
    assert.equal(r.attempts, 2);
    assert.equal(r.last_error, null);
  });

  test("after the last attempt an email is abandoned, not reported as sent", async () => {
    await queue("c");
    const transport = delivery.mockTransport();
    transport.failNext(99);
    for (let i = 0; i < delivery.MAX_ATTEMPTS; i++) {
      await delivery.deliverDue(sql, transport);
      clock.advance(3 * 60 * 60 * 1000);
    }
    const r = await row();
    assert.equal(r.status, "abandoned");
    assert.equal(r.attempts, delivery.MAX_ATTEMPTS);
    assert.equal(r.sent_at, null);
    assert.equal(transport.sent.length, 0);
  });

  test("a send interrupted mid-way is reclaimed later with the same idempotency key", async () => {
    await queue("d");
    await sql`UPDATE email_outbox SET status = 'sending', attempts = 1, claimed_at = ${clock.now()}`;
    const transport = delivery.mockTransport();
    assert.equal((await delivery.deliverDue(sql, transport)).accepted, 0, "a fresh claim is left alone");
    clock.advance(delivery.STALE_MS + 1000);
    assert.equal((await delivery.deliverDue(sql, transport)).accepted, 1);
    const r = await row();
    assert.equal(transport.sent[0].idempotencyKey, `outbox-${r.id}`);
  });
});

describe("resend transport", () => {
  const fakeFetch = (status, body) => {
    const calls = [];
    const fn = async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    };
    fn.calls = calls;
    return fn;
  };
  const queue = (key) => mailer.queueEmail(sql, { to: "r@example.test", template: "renewal_receipt", lang: "he", data: SAMPLE, dedupeKey: key });

  test("sends with the API key, the idempotency key and escaped right-to-left HTML", async () => {
    await queue("r1");
    const fetchImpl = fakeFetch(200, { id: "re_1" });
    const transport = delivery.resendTransport({ apiKey: "re_test", from: "IQSona <x@example.test>", fetchImpl });
    assert.equal((await delivery.deliverDue(sql, transport)).accepted, 1);
    const call = fetchImpl.calls[0];
    assert.equal(call.url, "https://api.resend.com/emails");
    assert.equal(call.init.headers.Authorization, "Bearer re_test");
    const [row] = await sql`SELECT id, status, provider_message_id FROM email_outbox`;
    assert.equal(call.init.headers["Idempotency-Key"], `outbox-${row.id}`);
    assert.match(call.body.html, /dir="rtl"/);
    assert.equal(row.status, "accepted");
    assert.equal(row.provider_message_id, "re_1");
  });

  test("a permanent error stops at once; a rate limit is retried", async () => {
    await queue("r2");
    await delivery.deliverDue(sql, delivery.resendTransport({ apiKey: "k", from: "f", fetchImpl: fakeFetch(403, { name: "validation_error" }) }));
    let [row] = await sql`SELECT status, attempts, last_error FROM email_outbox`;
    assert.equal(row.status, "abandoned");
    assert.equal(row.attempts, 1);
    assert.doesNotMatch(row.last_error, /@/, "no address in the error");
    await sql`DELETE FROM email_outbox`;
    await queue("r3");
    await delivery.deliverDue(sql, delivery.resendTransport({ apiKey: "k", from: "f", fetchImpl: fakeFetch(429, { name: "rate_limit_exceeded" }) }));
    [row] = await sql`SELECT status FROM email_outbox`;
    assert.equal(row.status, "failed");
  });

  test("HTML escapes everything from the text", () => {
    assert.doesNotMatch(delivery.toHtml("<script>x</script>", "en"), /<script>/);
  });
});

describe("expiration email", () => {
  test("a cancelled membership reaching its end gets one expiration email", async () => {
    const { runBilling } = await import("../src/billing/subscriptions.js");
    const [user] = await sql`INSERT INTO users (email, lang) VALUES ('exp@example.test', 'it') RETURNING id`;
    await sql`
      INSERT INTO subscriptions (user_id, status, plan, provider, currency, current_period_end, cancel_at_period_end, started_at, updated_at)
      VALUES (${user.id}, 'active', 'monthly', 'mock', 'ILS', ${new Date(clock.now().getTime() - 1000)}, true, now(), now())`;
    await runBilling();
    await runBilling();
    const rows = await sql`SELECT template, lang FROM email_outbox WHERE to_email = 'exp@example.test'`;
    assert.deepEqual(rows.map((r) => [r.template, r.lang]), [["subscription_expired", "it"]]);
  });
});

