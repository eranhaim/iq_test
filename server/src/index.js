import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { config } from "./config.js";
import { migrate } from "./db.js";
import { runBilling } from "./billing/subscriptions.js";
import { sql } from "./db.js";
import { deliverDue, mockTransport } from "./email/delivery.js";

await migrate();
serve({ fetch: app.fetch, port: config.port }, ({ port }) =>
  console.log(`IQSona API listening on :${port}`),
);

// Billing job: renewal reminders, renewals, and ends of paid periods.
// Safe to run on several instances at once (row locks, SKIP LOCKED).
setInterval(() => {
  runBilling().catch((err) => console.error("billing job failed", err));
}, config.billingIntervalMs);

// Email delivery. Only the mock transport exists: outside production, queued
// emails are marked accepted by it and never leave this machine. Production
// stays unsent (status "queued") until a real transport is implemented.
if (!config.isProd) {
  const transport = mockTransport();
  setInterval(() => {
    deliverDue(sql, transport).catch((err) => console.error("email delivery failed", err));
  }, 30_000);
}
