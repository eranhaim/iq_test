/**
 * Language selection: BCP 47 normalization, Accept-Language parsing, the
 * preference order from the localization spec, and the account preference.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Browser, setup, signIn, teardown } from "./helpers.js";
import {
  countryHint,
  normalizeTag,
  parseAcceptLanguage,
  resolveLanguage,
} from "../../src/i18n/negotiate.js";

describe("language negotiation", () => {
  test("BCP 47 tags fold to the supported language", () => {
    assert.equal(normalizeTag("es-MX"), "es");
    assert.equal(normalizeTag("EN_us"), "en");
    assert.equal(normalizeTag("he-IL"), "he");
    assert.equal(normalizeTag("iw"), "he");
    assert.equal(normalizeTag("ru-RU"), "ru");
    assert.equal(normalizeTag("it-CH"), "it");
    assert.equal(normalizeTag("fr-FR"), null);
    assert.equal(normalizeTag(""), null);
    assert.equal(normalizeTag(undefined), null);
  });

  test("Accept-Language respects q, ignores q=0 and the wildcard", () => {
    assert.deepEqual(parseAcceptLanguage("fr-CH, fr;q=0.9, en;q=0.8, de;q=0.7, *;q=0.5"), ["fr-CH", "fr", "en", "de"]);
    assert.deepEqual(parseAcceptLanguage("en;q=0.2, he"), ["he", "en"]);
    assert.deepEqual(parseAcceptLanguage("he;q=0, es"), ["es"]);
    assert.deepEqual(parseAcceptLanguage("*"), []);
    assert.deepEqual(parseAcceptLanguage(""), []);
    assert.deepEqual(parseAcceptLanguage("ru;q=0.5, it;q=0.5"), ["ru", "it"], "equal q keeps header order");
    assert.deepEqual(parseAcceptLanguage("es;q=abc, it"), ["it"], "an unreadable q is not a preference");
  });

  test("account preference beats this browser's choice, which beats the browser languages", () => {
    assert.deepEqual(resolveLanguage({ account: "ru", local: "it", browser: ["he"] }), { lang: "ru", source: "account" });
    assert.deepEqual(resolveLanguage({ local: "it", browser: ["he"] }), { lang: "it", source: "local" });
    assert.deepEqual(resolveLanguage({ browser: ["fr-FR", "es-AR", "en"] }), { lang: "es", source: "browser" });
    assert.deepEqual(resolveLanguage({ browser: ["fr", "de"] }), { lang: "en", source: "fallback" });
    assert.deepEqual(resolveLanguage({}), { lang: "en", source: "fallback" });
  });

  test("a country is only a hint, never over a choice or a browser language", () => {
    assert.equal(countryHint("IL"), "he");
    assert.equal(countryHint("XX"), null);
    assert.equal(countryHint("T1"), null);
    assert.deepEqual(resolveLanguage({ browser: [], country: "IL" }), { lang: "he", source: "country" });
    assert.deepEqual(resolveLanguage({ browser: ["fr"], country: "IL" }), { lang: "en", source: "fallback" });
    assert.deepEqual(resolveLanguage({ local: "it", country: "IL" }), { lang: "it", source: "local" });
    assert.deepEqual(resolveLanguage({ browser: ["en"], country: "RU" }), { lang: "en", source: "browser" });
  });
});

describe("account language preference", () => {
  let sql;
  let app;
  before(async () => {
    ({ sql, app } = await setup());
  });
  after(teardown);

  test("a signed-in user can save and clear an explicit language", async () => {
    const b = new Browser(app);
    await signIn(sql, b, "lang@example.test");
    let res = await b.request("PUT", "/api/me/language", { lang: "ru" });
    assert.equal(res.status, 200);
    assert.equal((await b.get("/api/me")).json.user.preferred_lang, "ru");
    res = await b.request("PUT", "/api/me/language", { lang: null });
    assert.equal(res.status, 200);
    assert.equal((await b.get("/api/me")).json.user.preferred_lang, null);
  });

  test("only supported languages are accepted, and only when signed in", async () => {
    const b = new Browser(app);
    assert.equal((await b.request("PUT", "/api/me/language", { lang: "he" })).status, 401);
    await signIn(sql, b, "lang2@example.test");
    for (const lang of ["fr", "he-IL", 5, ""]) {
      assert.equal((await b.request("PUT", "/api/me/language", { lang })).status, 400, String(lang));
    }
  });
});
