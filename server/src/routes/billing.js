import { Hono } from "hono";
import { PLAN, introEnd } from "../billing/plan.js";
import { clock } from "../clock.js";
import { checkoutProvider } from "../payments/index.js";

export const billing = new Hono();

/**
 * The plan as the site should display it. Prices live only on the server;
 * the site formats these numbers and shows the real first renewal date.
 */
billing.get("/plan", (c) => {
  const provider = checkoutProvider();
  return c.json({
    currency: PLAN.currency,
    initialMinor: PLAN.initialMinor,
    renewalMinor: PLAN.renewalMinor,
    introDays: PLAN.introDays,
    firstRenewalAt: introEnd(clock.now()),
    termsVersion: PLAN.termsVersion,
    available: !!provider,
    testMode: provider?.name === "mock",
  });
});
