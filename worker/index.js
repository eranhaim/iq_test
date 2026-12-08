/**
 * Serves the built site from static assets and forwards /api/* to the IQSona
 * API on the VPS, so the browser only ever talks to iqsona.com (same-origin
 * cookies, no CORS).
 *
 * Config: vars.API_ORIGIN in wrangler.jsonc, and the PROXY_SECRET secret
 * (`npx wrangler secret put PROXY_SECRET`), which must match the API's .env.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    const target = new URL(url.pathname + url.search, env.API_ORIGIN);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.set("x-client-ip", request.headers.get("cf-connecting-ip") || "");
    headers.set("x-client-country", request.cf?.country || "");
    if (env.PROXY_SECRET) headers.set("x-proxy-secret", env.PROXY_SECRET);

    return fetch(target, {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      redirect: "manual",
    });
  },
};
