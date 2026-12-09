import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Browser, makeMember, setup, signIn, teardown } from "./helpers.js";
import { sheet } from "./fixtures.js";
import { PLAN } from "../src/billing/plan.js";

const PLAN_TERMS = PLAN.termsVersion;

let sql;
let app;

before(async () => {
  ({ sql, app } = await setup());
});
after(teardown);

/** Fails if a response body mentions a score in any form. */
function assertNoScore(body, label) {
  const text = JSON.stringify(body ?? null);
  assert.ok(!/"(iq|correct|total|score|latestResult)"\s*:\s*[^n]/.test(text), `${label} leaked a score: ${text}`);
}

async function submit(browser, answers = sheet(), extra = {}) {
  return browser.post("/api/me/quiz-attempts", { answers, durationSeconds: 300, lang: "en", ...extra });
}

describe("server-side scoring", () => {
  test("the server computes the score; client score fields are ignored", async () => {
    const b = new Browser(app);
    const res = await submit(b, sheet({ right: false }), { correct: 33, total: 33, iq: 150 });
    assert.equal(res.status, 200);
    const [row] = await sql`SELECT correct, total, iq FROM quiz_attempts WHERE id = ${res.json.id}`;
    assert.deepEqual(row, { correct: 0, total: 33, iq: 85 });
  });

  test("a perfect sheet scores 150 and is stored, not returned", async () => {
    const b = new Browser(app);
    const res = await submit(b, sheet());
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.json), ["id"]);
    const [row] = await sql`SELECT iq FROM quiz_attempts WHERE id = ${res.json.id}`;
    assert.equal(row.iq, 150);
  });

  test("malformed or partial sheets are rejected", async () => {
    const b = new Browser(app);
    const { q40, ...partial } = sheet();
    const cases = [
      [{ answers: partial }, "incomplete_attempt"],
      [{ answers: { ...sheet(), q1: 9 } }, "invalid_answers"],
      [{ answers: { ...sheet(), q999: 0 } }, "invalid_answers"],
      [{ answers: [1, 2, 3] }, "invalid_answers"],
      [{ correct: 33, total: 33 }, "invalid_answers"],
    ];
    for (const [body, error] of cases) {
      const res = await b.post("/api/me/quiz-attempts", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.json.error, error);
    }
    const notJson = await b.request("POST", "/api/me/quiz-attempts", "{not json");
    assert.equal(notJson.status, 400);
  });

  test("oversized bodies are refused", async () => {
    const b = new Browser(app);
    const res = await b.post("/api/me/quiz-attempts", { answers: sheet(), pad: "x".repeat(20_000) });
    assert.equal(res.status, 413);
  });

  test("resubmitting is rate limited per browser", async () => {
    const b = new Browser(app);
    let last;
    for (let i = 0; i < 11; i += 1) last = await submit(b);
    assert.equal(last.status, 429);
  });
});

describe("paywall", () => {
  test("anonymous visitors never get a score back", async () => {
    const b = new Browser(app);
    const saved = await submit(b);
    assertNoScore(saved.json, "POST /me/quiz-attempts");
    const me = await b.get("/api/me");
    assert.deepEqual(me.json, { user: null });
    const email = await b.post(`/api/me/quiz-attempts/${saved.json.id}/email`, { email: "anon@example.test" });
    assertNoScore(email.json, "POST email");
    const checkout = await b.post("/api/checkout", {
      attemptId: saved.json.id,
      lang: "en",
      consent: { accepted: true, termsVersion: PLAN_TERMS },
    });
    assert.equal(checkout.status, 200);
    assertNoScore(checkout.json, "POST /checkout");
  });

  test("a signed-in non-member gets no score", async () => {
    const b = new Browser(app);
    await signIn(sql, b, "free@example.test");
    await submit(b);
    const me = await b.get("/api/me");
    assert.equal(me.json.isMember, false);
    assert.equal(me.json.latestResult, null);
  });

  test("a member gets their own latest score", async () => {
    const b = new Browser(app);
    const user = await signIn(sql, b, "member@example.test");
    await submit(b, sheet());
    await makeMember(sql, user.id);
    const me = await b.get("/api/me");
    assert.equal(me.json.isMember, true);
    assert.equal(me.json.latestResult.iq, 150);
  });

  test("expired, canceled-and-ended and pending memberships get no score", async () => {
    for (const [status, days] of [["active", -1], ["canceled", -1], ["pending", 30], ["past_due", -1]]) {
      const b = new Browser(app);
      const user = await signIn(sql, b, `lapsed-${status}-${days}@example.test`);
      await submit(b);
      await makeMember(sql, user.id, { status, days });
      const me = await b.get("/api/me");
      assert.equal(me.json.isMember, false, `${status} ${days}`);
      assert.equal(me.json.latestResult, null, `${status} ${days}`);
    }
  });

  test("a forged session cookie is treated as signed out", async () => {
    const b = new Browser(app);
    b.cookies.set("sid", "forged-token");
    const me = await b.get("/api/me");
    assert.deepEqual(me.json, { user: null });
  });
});

describe("result ownership", () => {
  test("a member never sees someone else's attempt", async () => {
    const alice = new Browser(app);
    const { json } = await submit(alice, sheet()); // anonymous attempt, scores 150
    const email = await alice.post(`/api/me/quiz-attempts/${json.id}/email`, { email: "alice@example.test" });
    assert.equal(email.status, 200);

    const mallory = new Browser(app);
    const m = await signIn(sql, mallory, "mallory@example.test");
    await makeMember(sql, m.id);
    const me = await mallory.get("/api/me");
    assert.equal(me.json.latestResult, null, "Mallory has no attempt of her own");
  });

  test("another browser cannot attach an email to, or check out, my attempt", async () => {
    const owner = new Browser(app);
    const { json } = await submit(owner);
    const other = new Browser(app);
    const email = await other.post(`/api/me/quiz-attempts/${json.id}/email`, { email: "x@example.test" });
    assert.equal(email.status, 404);
    const checkout = await other.post("/api/checkout", {
      attemptId: json.id,
      lang: "en",
      consent: { accepted: true, termsVersion: PLAN_TERMS },
    });
    assert.equal(checkout.status, 400);
  });

  test("an attempt is linked to the account of the browser that took it", async () => {
    const b = new Browser(app);
    await submit(b, sheet({ right: false }));
    const user = await signIn(sql, b, "linked@example.test");
    // Same linking /api/auth/verify does for this browser's anonymous history.
    await sql`UPDATE quiz_attempts SET user_id = ${user.id}
              WHERE user_id IS NULL AND visitor_id = ${b.cookies.get("vid")}`;
    await makeMember(sql, user.id);
    const me = await b.get("/api/me");
    assert.equal(me.json.latestResult.iq, 85);
  });
});

describe("admin endpoints", () => {
  test("need an admin session", async () => {
    const anon = new Browser(app);
    assert.equal((await anon.get("/api/admin/users")).status, 401);
    const user = new Browser(app);
    await signIn(sql, user, "plain@example.test");
    assert.equal((await user.get("/api/admin/users")).status, 403);
    const grant = await user.post("/api/admin/users/00000000-0000-0000-0000-000000000000/subscription", {
      action: "grant",
    });
    assert.equal(grant.status, 403);
    const admin = new Browser(app);
    await signIn(sql, admin, "admin@example.test", "admin");
    assert.equal((await admin.get("/api/admin/users")).status, 200);
  });
});

describe("analytics", () => {
  test("the quiz_complete event does not carry the score", async () => {
    const b = new Browser(app);
    const { json } = await submit(b);
    const [event] = await sql`
      SELECT props FROM events WHERE name = 'quiz_complete' AND props->>'attemptId' = ${json.id}`;
    assertNoScore(event.props, "quiz_complete props");
  });

  test("browsers cannot record server-only events", async () => {
    const b = new Browser(app);
    for (const name of ["payment_success", "quiz_complete", "signup"]) {
      const res = await b.post("/api/events", { name });
      assert.equal(res.status, 400, name);
    }
  });
});
