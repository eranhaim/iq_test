import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { config } from "./config.js";
import { migrate } from "./db.js";
import { runBilling } from "./billing/subscriptions.js";
import { sql } from "./db.js";
import { deliverDue, mockTransport, resendTransport } from "./email/delivery.js";

await migrate();
serve({ fetch: app.fetch, port: config.port }, ({ port }) =>
  console.log(`IQSona API listening on :${port}`),
);

// Billing job: renewal reminders, renewals, and ends of paid periods.
// Safe to run on several instances at once (row locks, SKIP LOCKED).
setInterval(() => {
  runBilling().catch((err) => console.error("billing job failed", err));
}, config.billingIntervalMs);

// Email delivery from the outbox. Production uses Resend (config refuses to
// start without RESEND_API_KEY); elsewhere a mock transport keeps messages in
// memory and nothing leaves this machine.
const transport = config.isProd
  ? resendTransport({ apiKey: config.resendApiKey, from: config.emailFrom })
  : mockTransport();
setInterval(() => {
  deliverDue(sql, transport).catch((err) => console.error("email delivery failed", err.message));
}, 30_000);
