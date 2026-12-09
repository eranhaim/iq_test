import { DAY, HOUR } from "../clock.js";

/**
 * The one plan, and the only place prices live. The site reads them from
 * GET /api/billing/plan; checkouts and subscriptions copy the amounts they
 * were sold at, so a later price change never alters an existing customer's
 * renewal without a new consent.
 */
export const PLAN = Object.freeze({
  id: "monthly-v1",
  currency: "ILS",
  initialMinor: 300, // 3 ILS today: the assessment report + 7 days of premium
  renewalMinor: 6000, // 60 ILS per month after that
  introDays: 7,
  // Bump when the consent wording or terms change; checkouts must send it back.
  termsVersion: "2026-12-09", // 2026-12-09: "IQ result" became "reasoning assessment report"
  // After a failed renewal: retry 1 day later, then 3 days later; then expire.
  retryDelaysMs: [1 * DAY, 3 * DAY],
  // Reminder email before the first 60 ILS charge.
  reminderBeforeMs: 3 * DAY,
  // If the provider can't tell us whether a charge went through, try again
  // (same idempotency key) after this long.
  uncertainRetryMs: 1 * HOUR,
});

export const introEnd = (from) => new Date(from.getTime() + PLAN.introDays * DAY);

/** Same day of month `n` months later, clamped (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date, n) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

const ils = (minor) => `ILS ${(minor / 100).toFixed(2)}`;
const day = (date) => date.toISOString().slice(0, 10);

/**
 * The consent statement stored with each checkout. The site shows the same
 * terms in the visitor's language; this canonical English copy (with the
 * terms version, language, time, IP and browser) is the record.
 */
export function consentText(firstRenewalAt) {
  return (
    `I agree to pay ${ils(PLAN.initialMinor)} today for my reasoning assessment report and ${PLAN.introDays} days ` +
    `of premium access. Unless I cancel before ${day(firstRenewalAt)}, I will be charged ` +
    `${ils(PLAN.renewalMinor)} on ${day(firstRenewalAt)} and then ${ils(PLAN.renewalMinor)} ` +
    `every month until I cancel. I can cancel at any time in my account; premium access then ` +
    `continues until the end of the period I paid for, and my purchased report stays mine.`
  );
}
