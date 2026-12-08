import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { config } from "./config.js";
import { migrate } from "./db.js";
import { runBilling } from "./billing/subscriptions.js";

await migrate();
serve({ fetch: app.fetch, port: config.port }, ({ port }) =>
  console.log(`IQSona API listening on :${port}`),
);

// Billing job: renewal reminders, renewals, and ends of paid periods.
// Safe to run on several instances at once (row locks, SKIP LOCKED).
setInterval(() => {
  runBilling().catch((err) => console.error("billing job failed", err));
}, config.billingIntervalMs);
