/**
 * Cross-cutting API protections: private responses are never cached, and
 * browsers can't send state-changing requests from another site.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Browser, setup, signIn, teardown } from "./helpers.js";

let sql;
let app;
before(async () => {
  ({ sql, app } = await setup());
});
after(teardown);

test("API responses are marked no-store and nosniff", async () => {
  const b = new Browser(app);
  await signIn(sql, b, "cache@example.test");
  for (const url of ["/api/me", "/api/assessment/status", "/api/billing/plan", "/api/nope"]) {
    const res = await app.request(url, { headers: { cookie: `sid=${b.cookies.get("sid")}` } });
    assert.equal(res.headers.get("cache-control"), "no-store", url);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", url);
  }
});

test("state-changing requests from another site are refused", async () => {
  const b = new Browser(app);
  await signIn(sql, b, "csrf@example.test");
  const evil = await b.request("PUT", "/api/me/language", { lang: "ru" }, { origin: "https://evil.example" });
  assert.equal(evil.status, 403);
  assert.equal(evil.json.error, "cross_origin");
  const [row] = await sql`SELECT preferred_lang FROM users WHERE email = 'csrf@example.test'`;
  assert.equal(row.preferred_lang, null, "nothing changed");

  const site = await b.request("PUT", "/api/me/language", { lang: "ru" }, { origin: "http://localhost:8000" });
  assert.equal(site.status, 200, "the site's own origin is allowed");
  const noOrigin = await b.request("PUT", "/api/me/language", { lang: "he" });
  assert.equal(noOrigin.status, 200, "non-browser clients send no Origin");
});

test("reads and payment callbacks are not subject to the origin check", async () => {
  const b = new Browser(app);
  const read = await b.request("GET", "/api/assessment/status", undefined, { origin: "https://evil.example" });
  assert.equal(read.status, 200);
  const res = await app.request("/api/payments/mock/notify", {
    method: "POST",
    headers: { origin: "https://elsewhere.example", "content-type": "application/json" },
    body: "{}",
  });
  const body = await res.json();
  // An unsigned notification is refused by the provider's signature check, not by Origin.
  assert.notEqual(body.error, "cross_origin");
  assert.ok(body.result, "the notification handler ran");
});
