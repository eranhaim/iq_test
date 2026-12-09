/**
 * Reasoning assessment: content validation, the session flow on the server,
 * memory exposure rules, recovery, duplicates, ownership, scoring, reports
 * and preservation of legacy results. Synthetic content only.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { FIXTURE_LOCALES, answerFor, fixtureItems, writeFixture } from "./assessment-fixture.js";
import { Browser, makeMember, setup, signIn, teardown } from "./helpers.js";

let sql;
let app;
let clock;
let content;
let flow;
const PER_DOMAIN = 4;
const ITEMS = fixtureItems(PER_DOMAIN);
const answerOf = Object.fromEntries(ITEMS.map((it) => [it.id, answerFor(it.n)]));
const wrongOf = (id) => (answerOf[id] === "A" ? "B" : "A");
let fixtureDir;

function useContent(dir) {
  if (dir === undefined) delete process.env.ASSESSMENT_CONTENT_DIR;
  else process.env.ASSESSMENT_CONTENT_DIR = dir;
  content.resetBank();
}

before(async () => {
  ({ sql, app } = await setup());
  ({ clock } = await import("../src/clock.js"));
  content = await import("../src/assessment/content.js");
  flow = await import("../src/assessment/flow.js");
  fixtureDir = writeFixture({ perDomain: PER_DOMAIN });
  useContent(fixtureDir);
});

after(async () => {
  useContent(undefined);
  await teardown();
});

beforeEach(async () => {
  clock.reset();
  useContent(fixtureDir);
  await sql`TRUNCATE assessment_sessions, assessment_responses, quiz_attempts, users, sessions, subscriptions, events CASCADE`;
});

const newId = () => crypto.randomUUID();

async function start(b, lang = "en", extra = {}) {
  const res = await b.post("/api/assessment/sessions", { lang, clientSessionId: newId(), ...extra });
  assert.ok([200, 201].includes(res.status), JSON.stringify(res.json));
  return res.json.session;
}

/** Plays a memory item properly: exposure, wait its length, complete. */
async function expose(b, sid, step) {
  const ex = await b.post(`/api/assessment/sessions/${sid}/exposure`, { itemId: step.itemId });
  assert.equal(ex.status, 200, JSON.stringify(ex.json));
  clock.advance(ex.json.durationMs + 50);
  const done = await b.post(`/api/assessment/sessions/${sid}/exposure/complete`, { itemId: step.itemId });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  return { exposure: ex.json, step: done.json.step };
}

/**
 * Runs a whole session. `pick(step)` returns a choice id, or "invalidate" for
 * a memory item. Returns the final response and every step seen.
 */
async function runAll(b, sid, pick = (s) => answerOf[s.itemId]) {
  let { json } = await b.get(`/api/assessment/sessions/${sid}`);
  let step = json.step;
  const seen = [];
  for (;;) {
    seen.push(step);
    let choice = pick(step);
    if (step.kind === "memory" && step.phase === "ready") {
      if (choice === "invalidate") {
        await b.post(`/api/assessment/sessions/${sid}/exposure`, { itemId: step.itemId });
        const r = await b.post(`/api/assessment/sessions/${sid}/invalidate`, { itemId: step.itemId, reason: "hidden" });
        assert.equal(r.status, 200);
        if (r.json.completed) return { final: r.json, seen };
        step = r.json.step;
        continue;
      }
      step = (await expose(b, sid, step)).step;
      seen.push(step);
      choice = pick(step);
    }
    const res = await b.post(`/api/assessment/sessions/${sid}/answers`, { itemId: step.itemId, choiceId: choice });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    if (res.json.completed) return { final: res.json, seen };
    step = res.json.step;
  }
}

describe("content loading", () => {
  test("the synthetic fixture loads in all five languages", () => {
    const r = content.loadContent(fixtureDir);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.deepEqual(r.bank.locales, FIXTURE_LOCALES);
    assert.equal(r.bank.items.length, PER_DOMAIN * 6);
    assert.match(r.bank.contentHash, /^[0-9a-f]{16}$/);
  });

  test("no directory configured: unavailable, never a substitute", () => {
    assert.equal(content.loadContent("").reason, "not_configured");
    assert.equal(content.loadContent(path.join(fixtureDir, "nope")).reason, "unreadable");
  });

  test("an answer outside A-D makes the whole assessment invalid", () => {
    const dir = writeFixture({ mutate: (f) => (f.solutions.items[3].answer_id = "E") });
    assert.equal(content.loadContent(dir).ok, false);
  });

  test("a broken memory stimulus makes the assessment invalid", () => {
    const dir = writeFixture({ mutate: (f) => (f.visuals.items.find((v) => v.visual.type === "memory_grid").visual.stimulus = [99]) });
    assert.equal(content.loadContent(dir).ok, false);
  });

  test("a missing or inconsistent language is not offered; the rest are", () => {
    const dir = writeFixture({
      mutate: (f) => {
        f.locales.ru = null;
        f.locales.it.items[2].choices[1].text = f.locales.it.items[2].choices[0].text; // duplicate choice text
        f.locales.es.items[5].id = "WRONG";
      },
    });
    const r = content.loadContent(dir);
    assert.equal(r.ok, true);
    assert.deepEqual(r.bank.locales, ["he", "en"]);
    assert.deepEqual(Object.keys(r.bank.localeProblems).sort(), ["es", "it", "ru"]);
  });

  test("changing any file changes the content hash", () => {
    const a = content.loadContent(writeFixture()).bank.contentHash;
    const b = content.loadContent(writeFixture({ mutate: (f) => (f.locales.en.items[0].prompt += "!") })).bank.contentHash;
    assert.notEqual(a, b);
  });

  test("item order interleaves the six domains; withdrawn items are left out", () => {
    const dir = writeFixture({ mutate: (f) => (f.solutions.items[0].scored = false) });
    const bank = content.loadContent(dir).bank;
    const order = flow.itemOrder(bank);
    assert.equal(order.length, PER_DOMAIN * 6 - 1);
    assert.ok(!order.includes("SYN-LOG-01"));
    assert.equal(order[0], "SYN-LOG-02");
    assert.deepEqual(order.slice(0, 6).map((id) => id.slice(4, 7)), ["LOG", "NUM", "ABS", "SPA", "MEM", "VER"]);
  });
});

describe("availability", () => {
  test("without content the API says unavailable (503), it doesn't invent questions", async () => {
    useContent(undefined);
    const b = new Browser(app);
    assert.deepEqual((await b.get("/api/assessment/status")).json, { available: false });
    const res = await b.post("/api/assessment/sessions", { lang: "en", clientSessionId: newId() });
    assert.equal(res.status, 503);
    assert.equal(res.json.error, "assessment_unavailable");
  });

  test("status lists languages and domain counts, never items", async () => {
    const res = await new Browser(app).get("/api/assessment/status");
    assert.equal(res.json.available, true);
    assert.equal(res.json.itemCount, PER_DOMAIN * 6);
    assert.equal(res.json.domains.length, 6);
    assert.ok(!res.text.includes("Synthetic"));
  });

  test("a language without content is refused", async () => {
    const res = await new Browser(app).post("/api/assessment/sessions", { lang: "fr", clientSessionId: newId() });
    assert.equal(res.status, 400);
    assert.equal(res.json.error, "lang_unavailable");
  });
});

describe("session flow", () => {
  test("a full run scores on the server and stores a reasoning attempt without an IQ", async () => {
    const b = new Browser(app);
    const s = await start(b, "he");
    // Every second scored item answered wrong.
    let i = 0;
    const { final, seen } = await runAll(b, s.id, (step) => (i++ % 2 ? wrongOf(step.itemId) : answerOf[step.itemId]));
    assert.equal(final.completed, true);
    const [row] = await sql`SELECT * FROM quiz_attempts WHERE id = ${final.attemptId}`;
    assert.equal(row.kind, "reasoning");
    assert.equal(row.iq, null);
    assert.equal(row.total, PER_DOMAIN * 6);
    assert.equal(row.correct, Math.ceil((PER_DOMAIN * 6) / 2));
    assert.equal(row.lang, "he");
    assert.equal(row.invalid_count, 0);
    // Texts are in the session's language, whatever else happens.
    assert.ok(seen.filter((st) => st.prompt).every((st) => st.prompt.startsWith("[he]")));
  });

  test("steps never carry the key, and a memory item reveals nothing before its exposure", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const { seen } = await runAll(b, s.id);
    for (const step of seen) {
      const text = JSON.stringify(step);
      assert.ok(!/answer|correct|solution|stimulus/i.test(text), text);
      if (step.kind === "memory" && step.phase === "ready") {
        assert.equal(step.prompt, undefined);
        assert.equal(step.choices, undefined);
      }
    }
  });

  test("choices are shuffled per session and stay put across refreshes", async () => {
    const orders = new Set();
    for (let k = 0; k < 6; k++) {
      const b = new Browser(app);
      const s = await start(b);
      const one = (await b.get(`/api/assessment/sessions/${s.id}`)).json.step;
      const two = (await b.get(`/api/assessment/sessions/${s.id}`)).json.step;
      assert.deepEqual(one.choices, two.choices);
      orders.add(one.choices.map((c) => c.id).join(""));
    }
    assert.ok(orders.size > 1, "six sessions all had the same order");
  });

  test("refresh resumes at the same item; starting again returns the active session", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = (await b.get(`/api/assessment/sessions/${s.id}`)).json.step;
    await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: "A" });
    const again = await b.post("/api/assessment/sessions", { lang: "it", clientSessionId: newId() });
    assert.equal(again.json.resumed, true);
    assert.equal(again.json.session.id, s.id);
    assert.equal(again.json.session.lang, "en"); // the language is locked for the attempt
    assert.equal(again.json.session.position, 1);
    const status = await b.get("/api/assessment/status");
    assert.equal(status.json.active.id, s.id);
  });

  test("the same clientSessionId never creates two sessions", async () => {
    const b = new Browser(app);
    await b.get("/api/assessment/status"); // the visitor cookie, as any page load sets it
    const clientSessionId = newId();
    const [a, c] = await Promise.all([
      b.post("/api/assessment/sessions", { lang: "en", clientSessionId }),
      b.post("/api/assessment/sessions", { lang: "en", clientSessionId }),
    ]);
    assert.equal(a.json.session.id, c.json.session.id);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM assessment_sessions`;
    assert.equal(n, 1);
  });

  test("restart abandons the old session explicitly", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const fresh = await start(b, "ru", { restart: true });
    assert.notEqual(fresh.id, s.id);
    assert.equal(fresh.lang, "ru");
    const [old] = await sql`SELECT status, end_reason FROM assessment_sessions WHERE id = ${s.id}`;
    assert.deepEqual({ ...old }, { status: "abandoned", end_reason: "restarted" });
  });

  test("the first answer counts: a repeat is harmless, a change is refused", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = (await b.get(`/api/assessment/sessions/${s.id}`)).json.step;
    const first = await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: wrongOf(step.itemId) });
    assert.equal(first.status, 200);
    const repeat = await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: wrongOf(step.itemId) });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.json.duplicate, true);
    const change = await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: answerOf[step.itemId] });
    assert.equal(change.status, 409);
    assert.equal(change.json.error, "already_answered");
    const [r] = await sql`SELECT correct FROM assessment_responses WHERE session_id = ${s.id} AND item_id = ${step.itemId}`;
    assert.equal(r.correct, false);
  });

  test("only the current item can be answered; garbage is rejected", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = (await b.get(`/api/assessment/sessions/${s.id}`)).json.step;
    const later = ITEMS.find((it) => it.id !== step.itemId && it.domain === "VER").id;
    const skip = await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: later, choiceId: "A" });
    assert.equal(skip.status, 409);
    assert.equal(skip.json.error, "not_current_item");
    assert.equal(skip.json.step.itemId, step.itemId);
    assert.equal((await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: "E" })).status, 400);
    assert.equal((await b.post(`/api/assessment/sessions/${s.id}/answers`, { choiceId: "A" })).status, 400);
    assert.equal((await b.request("POST", `/api/assessment/sessions/${s.id}/answers`, "{bad")).status, 400);
  });

  test("a finished session is closed", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const { final } = await runAll(b, s.id);
    const res = await b.get(`/api/assessment/sessions/${s.id}`);
    assert.equal(res.status, 409);
    assert.equal(res.json.error, "session_closed");
    assert.equal(res.json.attemptId, final.attemptId);
  });

  test("if the content changes mid-session, the session ends instead of being misscored", async () => {
    const b = new Browser(app);
    const s = await start(b);
    useContent(writeFixture({ perDomain: PER_DOMAIN, mutate: (f) => (f.locales.en.items[0].prompt += " v2") }));
    const res = await b.get(`/api/assessment/sessions/${s.id}`);
    assert.equal(res.status, 409);
    assert.equal(res.json.error, "content_changed");
  });

  test("at most MAX_SESSIONS_PER_DAY sessions a day", async () => {
    const { MAX_SESSIONS_PER_DAY } = await import("../src/routes/assessment.js");
    const b = new Browser(app);
    for (let k = 0; k < MAX_SESSIONS_PER_DAY; k++) await start(b, "en", { restart: true });
    const res = await b.post("/api/assessment/sessions", { lang: "en", clientSessionId: newId(), restart: true });
    assert.equal(res.status, 429);
  });
});

describe("memory items", () => {
  /** Answers until the current item is a memory item; returns its step. */
  async function toMemory(b, sid, mode) {
    let step = (await b.get(`/api/assessment/sessions/${sid}`)).json.step;
    while (!(step.kind === "memory" && (!mode || step.visual.presentation === mode))) {
      if (step.kind === "memory") step = (await expose(b, sid, step)).step;
      step = (await b.post(`/api/assessment/sessions/${sid}/answers`, { itemId: step.itemId, choiceId: "A" })).json.step;
    }
    return step;
  }

  test("ready shows the format only; the first item of each mode asks for practice", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = await toMemory(b, s.id);
    assert.equal(step.phase, "ready");
    assert.equal(step.firstOfMode, true);
    assert.ok(step.visual.timing.maskMs > 0);
    assert.equal(step.visual.stimulus, undefined);
  });

  test("the question is unavailable until the exposure has run its course", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = await toMemory(b, s.id);
    const early = await b.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: "A" });
    assert.equal(early.status, 409);
    assert.equal(early.json.error, "exposure_required");
    const { exposure, step: question } = await expose(b, s.id, step);
    assert.ok(Array.isArray(exposure.stimulus));
    assert.equal(question.phase, "question");
    assert.equal(question.choices.length, 4);
    assert.equal(question.visual.stimulus, undefined);
  });

  test("no replay: a second exposure call voids the item", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = await toMemory(b, s.id);
    await b.post(`/api/assessment/sessions/${s.id}/exposure`, { itemId: step.itemId });
    const again = await b.post(`/api/assessment/sessions/${s.id}/exposure`, { itemId: step.itemId });
    assert.equal(again.json.invalidated, step.itemId);
    assert.notEqual(again.json.step.itemId, step.itemId);
  });

  test("finishing too early or too late voids the item", async () => {
    const b = new Browser(app);
    const s = await start(b);
    let step = await toMemory(b, s.id);
    await b.post(`/api/assessment/sessions/${s.id}/exposure`, { itemId: step.itemId });
    const tooSoon = await b.post(`/api/assessment/sessions/${s.id}/exposure/complete`, { itemId: step.itemId });
    assert.equal(tooSoon.json.invalidated, step.itemId);

    step = await toMemory(b, s.id);
    const ex = await b.post(`/api/assessment/sessions/${s.id}/exposure`, { itemId: step.itemId });
    clock.advance(ex.json.durationMs + flow.EXPOSURE_GRACE_MS + 1000);
    const tooLate = await b.post(`/api/assessment/sessions/${s.id}/exposure/complete`, { itemId: step.itemId });
    assert.equal(tooLate.json.invalidated, step.itemId);
    const reasons = await sql`SELECT invalid_reason FROM assessment_responses WHERE session_id = ${s.id} AND status = 'invalid'`;
    assert.deepEqual(reasons.map((r) => r.invalid_reason), ["timing", "timing"]);
  });

  test("an interrupted exposure (hidden page) is voided; a visible question can't be", async () => {
    const b = new Browser(app);
    const s = await start(b);
    let step = await toMemory(b, s.id);
    await b.post(`/api/assessment/sessions/${s.id}/exposure`, { itemId: step.itemId });
    const hidden = await b.post(`/api/assessment/sessions/${s.id}/invalidate`, { itemId: step.itemId, reason: "hidden" });
    assert.equal(hidden.json.invalidated, step.itemId);

    step = await toMemory(b, s.id);
    const { step: question } = await expose(b, s.id, step);
    const late = await b.post(`/api/assessment/sessions/${s.id}/invalidate`, { itemId: question.itemId, reason: "hidden" });
    assert.equal(late.status, 409); // the question stays answerable: no dropping a hard item
  });

  test("a reload during the exposure voids it, whenever it happens", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const step = await toMemory(b, s.id);
    const ex = await b.post(`/api/assessment/sessions/${s.id}/exposure`, { itemId: step.itemId });
    clock.advance(ex.json.durationMs); // within the valid window: still no replay, no question
    const resumed = await b.get(`/api/assessment/sessions/${s.id}`);
    assert.equal(resumed.json.invalidated, step.itemId);
    assert.notEqual(resumed.json.step.itemId, step.itemId);
  });

  test("voided items leave the denominator; a domain with too few valid items is insufficient", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const { final } = await runAll(b, s.id, (step) => (step.kind === "memory" && step.phase === "ready" ? "invalidate" : answerOf[step.itemId]));
    const [row] = await sql`SELECT correct, total, invalid_count, domain_scores FROM quiz_attempts WHERE id = ${final.attemptId}`;
    assert.equal(row.invalid_count, PER_DOMAIN);
    assert.equal(row.total, PER_DOMAIN * 5);
    assert.equal(row.correct, PER_DOMAIN * 5);
    assert.equal(row.domain_scores.MEM.sufficient, false);
    assert.equal(row.domain_scores.LOG.sufficient, true);
  });
});

describe("ownership and reports", () => {
  test("another browser can't read or answer a session", async () => {
    const owner = new Browser(app);
    const s = await start(owner);
    const step = (await owner.get(`/api/assessment/sessions/${s.id}`)).json.step;
    const stranger = new Browser(app);
    assert.equal((await stranger.get(`/api/assessment/sessions/${s.id}`)).status, 404);
    assert.equal((await stranger.post(`/api/assessment/sessions/${s.id}/answers`, { itemId: step.itemId, choiceId: "A" })).status, 404);
    assert.equal((await stranger.get(`/api/assessment/sessions/not-a-uuid`)).status, 404);
  });

  test("the report needs the signed-in owner and a purchase (or membership)", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const { final } = await runAll(b, s.id);
    const url = `/api/assessment/results/${final.attemptId}`;
    assert.equal((await b.get(url)).status, 401);

    const user = await signIn(sql, b, "owner@example.test");
    // Not linked to this account yet (anonymous attempt): not found.
    assert.equal((await b.get(url)).status, 404);
    await sql`UPDATE quiz_attempts SET user_id = ${user.id} WHERE id = ${final.attemptId}`;
    const locked = await b.get(url);
    assert.equal(locked.status, 402);
    assert.equal(locked.json.error, "locked");

    await sql`UPDATE quiz_attempts SET unlocked_at = now() WHERE id = ${final.attemptId}`;
    const report = await b.get(url);
    assert.equal(report.status, 200);
    assert.equal(report.json.correct, PER_DOMAIN * 6);
    assert.equal(report.json.valid, PER_DOMAIN * 6);
    assert.equal(report.json.domains.length, 6);
    assert.equal(report.json.purchased, true);
    assert.ok(!/SYN-|Synthetic|answer/i.test(report.text), "aggregates only");

    const other = new Browser(app);
    await signIn(sql, other, "other@example.test");
    assert.equal((await other.get(url)).status, 404);
  });

  test("a member sees an unpurchased report; it stays after a purchase when membership ends", async () => {
    const b = new Browser(app);
    const user = await signIn(sql, b, "member@example.test");
    const s = await start(b);
    const { final } = await runAll(b, s.id);
    const url = `/api/assessment/results/${final.attemptId}`;
    await makeMember(sql, user.id);
    assert.equal((await b.get(url)).status, 200);
    await makeMember(sql, user.id, { status: "expired", days: -1 });
    assert.equal((await b.get(url)).status, 402);
    await sql`UPDATE quiz_attempts SET unlocked_at = now() WHERE id = ${final.attemptId}`;
    assert.equal((await b.get(url)).status, 200);
  });

  test("/api/me shows the latest purchased result, legacy or reasoning, unchanged", async () => {
    const b = new Browser(app);
    const user = await signIn(sql, b, "history@example.test");
    // A legacy result from before the new assessment.
    await sql`
      INSERT INTO quiz_attempts (visitor_id, user_id, answers, correct, total, iq, unlocked_at, created_at)
      VALUES ('legacy-visitor', ${user.id}, '{}', 20, 33, 124, now(), now() - interval '30 days')`;
    let me = (await b.get("/api/me")).json;
    assert.equal(me.latestResult.kind, "legacy_iq");
    assert.equal(me.latestResult.iq, 124);

    const s = await start(b);
    const { final } = await runAll(b, s.id);
    await sql`UPDATE quiz_attempts SET unlocked_at = now() WHERE id = ${final.attemptId}`;
    me = (await b.get("/api/me")).json;
    assert.equal(me.latestResult.kind, "reasoning");
    assert.equal(me.latestResult.iq, null);
    const [legacy] = await sql`SELECT iq, correct, total FROM quiz_attempts WHERE kind = 'legacy_iq'`;
    assert.deepEqual({ ...legacy }, { iq: 124, correct: 20, total: 33 });
  });

  test("the retired legacy quiz endpoint answers 410 when not re-enabled", async () => {
    const { config } = await import("../src/config.js");
    config.legacyQuiz = false;
    try {
      const res = await new Browser(app).post("/api/me/quiz-attempts", { answers: {} });
      assert.equal(res.status, 410);
      assert.equal(res.json.error, "legacy_assessment_retired");
    } finally {
      config.legacyQuiz = true;
    }
  });

  test("the funnel works on a reasoning attempt: email capture, then checkout", async () => {
    const b = new Browser(app);
    const s = await start(b);
    const { final } = await runAll(b, s.id);
    const email = await b.post(`/api/me/quiz-attempts/${final.attemptId}/email`, { email: "buyer@example.test" });
    assert.equal(email.status, 200);
    const { PLAN } = await import("../src/billing/plan.js");
    const co = await b.post("/api/checkout", {
      attemptId: final.attemptId,
      lang: "en",
      consent: { accepted: true, termsVersion: PLAN.termsVersion },
    });
    assert.equal(co.status, 200, JSON.stringify(co.json));
    assert.match(co.json.ref, /^IQ-/);
  });
});

test("the fixture is synthetic: no real item ids in the repository's test data", () => {
  const text = fs.readFileSync(new URL("./assessment-fixture.js", import.meta.url), "utf8");
  assert.ok(!/IQS-[A-Z]{3}-\d/.test(text));
});
