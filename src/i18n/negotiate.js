/**
 * Language negotiation, following the localization QA spec:
 *
 *   explicit account preference > explicit local preference
 *     > browser languages (in order, by q) > English
 *
 * A country (CF-IPCountry) is only a hint: it is used when the browser gives
 * no language at all, and never over any explicit choice. Nothing here reads
 * or stores an IP address or a location.
 *
 * Plain JavaScript with no browser APIs, so the server tests can import it.
 */
export const SUPPORTED = ["en", "he", "es", "ru", "it"];
export const FALLBACK = "en";

/** BCP 47 tag -> supported language id, or null. es-MX -> es, iw -> he, EN_us -> en. */
export function normalizeTag(tag) {
  if (typeof tag !== "string") return null;
  const primary = tag.trim().replace(/_/g, "-").split("-")[0].toLowerCase();
  const folded = primary === "iw" ? "he" : primary; // legacy code for Hebrew
  return SUPPORTED.includes(folded) ? folded : null;
}

/**
 * Accept-Language header -> tags ordered by preference. Ignores q=0 and the
 * "*" wildcard (not a preference), keeps header order between equal q values.
 */
export function parseAcceptLanguage(header) {
  if (typeof header !== "string" || !header.trim()) return [];
  return header
    .split(",")
    .slice(0, 32)
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      let q = 1;
      for (const p of params) {
        const m = /^\s*q\s*=(.*)$/i.exec(p);
        if (m) q = /^\s*[0-9.]+\s*$/.test(m[1]) ? Number(m[1]) : 0;
      }
      return { tag: tag.trim(), q: Number.isFinite(q) ? Math.min(q, 1) : 0, index };
    })
    .filter((x) => x.tag && x.tag !== "*" && x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map((x) => x.tag);
}

/** First supported language in a preference-ordered list of tags. */
export function firstSupported(tags) {
  for (const tag of tags || []) {
    const lang = normalizeTag(tag);
    if (lang) return lang;
  }
  return null;
}

/** Country code -> language hint. XX (unknown) and T1 (Tor) give nothing. */
const COUNTRY_HINT = {
  IL: "he",
  ES: "es", MX: "es", AR: "es", CO: "es", CL: "es", PE: "es", VE: "es", EC: "es", GT: "es",
  CU: "es", BO: "es", DO: "es", HN: "es", PY: "es", SV: "es", NI: "es", CR: "es", PA: "es", UY: "es",
  RU: "ru", BY: "ru", KZ: "ru", KG: "ru",
  IT: "it", SM: "it", VA: "it",
};
export function countryHint(country) {
  if (typeof country !== "string") return null;
  const code = country.trim().toUpperCase();
  if (code === "XX" || code === "T1") return null;
  return COUNTRY_HINT[code] ?? null;
}

/**
 * Picks the language and says why: "account", "local", "browser", "country"
 * or "fallback". `browser` is a preference-ordered list of tags
 * (navigator.languages, or parseAcceptLanguage on the server).
 */
export function resolveLanguage({ account, local, browser, country } = {}) {
  const acc = normalizeTag(account);
  if (acc) return { lang: acc, source: "account" };
  const loc = normalizeTag(local);
  if (loc) return { lang: loc, source: "local" };
  const fromBrowser = firstSupported(browser);
  if (fromBrowser) return { lang: fromBrowser, source: "browser" };
  if (!browser?.length) {
    const hint = countryHint(country);
    if (hint) return { lang: hint, source: "country" };
  }
  return { lang: FALLBACK, source: "fallback" };
}
