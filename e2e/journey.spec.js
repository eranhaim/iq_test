/**
 * One complete simulated customer journey: landing page, assessment, email,
 * consent, mock payment, report, premium training, account, cancellation.
 * Mock provider only; screenshots go to test-results/journey/ for review.
 */
import { expect, test } from "@playwright/test";
import { VIEWPORTS, answerStep, expectNoOverflow, signIn, watchErrors } from "./helpers.js";

const shot = (page, name) => page.screenshot({ path: `test-results/journey/${name}.png`, fullPage: true });

test("landing page to paid report, premium and cancellation", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const email = `journey-${Date.now()}@example.test`;

  await page.goto("/");
  await expect(page.locator("h1")).toBeVisible();
  await shot(page, "01-landing");

  await page.goto("/quiz");
  await page.getByRole("button", { name: "Start with a practice question" }).click();
  await page.locator(".as-choice input").nth(1).check();
  await page.getByRole("button", { name: "Confirm answer" }).click();
  await page.getByRole("button", { name: "Begin the assessment" }).click();
  await shot(page, "02-question");
  for (let i = 0; i < 20; i++) {
    if (await page.locator('input[type="email"]').isVisible().catch(() => false)) break;
    await answerStep(page);
  }

  await page.locator('input[type="email"]').fill(email);
  await shot(page, "03-email");
  await page.locator("button.pq-continue").click();

  await expect(page.getByRole("heading", { name: "Your result is ready" })).toBeVisible();
  await expectNoOverflow(page, "checkout");
  await shot(page, "04-checkout");
  const pay = page.getByRole("button", { name: /^Pay / });
  await page.locator(".pq-consent input").check();
  await pay.click();

  await page.getByRole("button", { name: "Simulate successful payment" }).click();
  await expect(page.getByRole("heading", { name: "Payment confirmed" })).toBeVisible({ timeout: 15_000 });
  await shot(page, "05-paid");

  await signIn(page, email);
  await page.goto("/account");
  await expect(page.getByRole("link", { name: "View full report" })).toBeVisible();
  await shot(page, "06-account");
  await page.getByRole("link", { name: "View full report" }).click();
  await expect(page.locator(".rp-bars li")).toHaveCount(6);
  await shot(page, "07-report");

  await page.goto("/train");
  await expect(page.locator("main")).toBeVisible();
  await expectNoOverflow(page, "training");
  await shot(page, "08-training");
  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 800 });
    for (const prefix of ["", "/he"]) {
      for (const path of ["/train", "/train/games", "/train/progress", "/train/learn", "/account"]) {
        await page.goto(`${prefix}${path}`);
        await expect(page.locator("main")).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("dir", prefix ? "rtl" : "ltr");
        await expectNoOverflow(page, `${prefix}${path} @${width}`);
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/account");
  await page.getByRole("button", { name: "Cancel membership" }).click();
  await expect(page.getByText(/your purchased report stays yours/)).toBeVisible();
  await page.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByText(/Your membership is cancelled/)).toBeVisible();
  await shot(page, "09-cancelled");
  expect(errors).toEqual([]);
});
