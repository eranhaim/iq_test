import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { config } from "./config.js";
import { sql } from "./db.js";
import { clientInfo, noStore, sameOrigin, session, visitor } from "./middleware.js";
import { admin } from "./routes/admin.js";
import { assessment } from "./routes/assessment.js";
import { auth } from "./routes/auth.js";
import { billing } from "./routes/billing.js";
import { checkout } from "./routes/checkout.js";
import { dev } from "./routes/dev.js";
import { events } from "./routes/events.js";
import { me } from "./routes/me.js";
import { payments } from "./routes/payments.js";
import { premium } from "./routes/premium.js";
import { upay } from "./routes/upay.js";

/** The API as a Hono app. index.js serves it; the tests call it directly. */
export const app = new Hono().basePath("/api");

app.use("*", noStore);

app.get("/health", async (c) => {
  await sql`SELECT 1`;
  return c.json({ ok: true });
});

// Payment providers call this directly; no visitor cookie or session.
app.use("/payments/*", clientInfo);
app.route("/payments/upay", upay);
app.route("/payments", payments);

app.use("*", sameOrigin, clientInfo, visitor, session);
app.route("/auth", auth);
app.route("/events", events);
app.route("/me", me);
app.route("/checkout", checkout);
app.route("/admin", admin);
app.route("/billing", billing);
app.route("/premium", premium);
app.route("/assessment", assessment);
if (config.devTools) app.route("/dev", dev);

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((err, c) => {
  // Deliberate HTTP errors from middleware, e.g. bodyLimit's 413.
  if (err instanceof HTTPException) {
    const error = err.status === 413 ? "payload_too_large" : "bad_request";
    return c.json({ error }, err.status);
  }
  // Message and stack only: error objects can carry query parameters (emails).
  console.error(`unhandled error on ${c.req.method} ${c.req.path}: ${err?.stack || err}`);
  return c.json({ error: "server_error" }, 500);
});
