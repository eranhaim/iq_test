/**
 * The reasoning assessment and report in a real browser, against the
 * synthetic fixture (12 items: 2 per area, one memory item per mode).
 */
import { expect, test } from "@playwright/test";
import { VIEWPORTS, answerStep, expectNoOverflow, helper, signIn, watchErrors } from "./helpers.js";

const TOTAL = 12;

async function startAssessment(page) {
  await page.goto("/quiz");
  await page.getByRole("button", { name: "Start with a practice question" }).click();
  await page.locator(".as-choice input").nth(1).check();
  await page.getByRole("button", { name: "Confirm answer" }).click();
  await expect(page.getByText("In the assessment you won't see whether an answer was right.")).toBeVisible();
  await page.getByRole("button", { name: "Begin the assessment" }).click();
  await expect(page.locator(".as-counter")).toHaveText(`Question 1 of ${TOTAL}`);
}

test("home and assessment intro fit every viewport, left-to-right and right-to-left", async ({ page }) => {
  const errors = watchErrors(page);
  for (const prefix of ["", "/he"]) {
    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${prefix}/`);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("dir", prefix ? "rtl" : "ltr");
      await expectNoOverflow(page, `home ${prefix || "/en"} @${width}`);
      await page.goto(`${prefix}/quiz`);
      await expect(page.locator(".as-intro")).toBeVisible();
      await expectNoOverflow(page, `quiz intro ${prefix || "/en"} @${width}`);
    }
  }
  expect(errors).toEqual([]);
});

test("a full attempt reaches checkout, and the purchased report shows every area", async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await startAssessment(page);
  for (let i = 0; i < TOTAL + 2; i++) {
    if (await page.getByRole("heading", { name: /Where should we send/ }).isVisible().catch(() => false)) break;
    await answerStep(page);
  }
  await expect(page.getByRole("heading", { name: /Where should we send/ })).toBeVisible();

  const attempt = await helper("/latest-attempt");
  expect(attempt).toMatchObject({ kind: "reasoning", total: TOTAL, invalid_count: 0, lang: "en" });

  const userId = await signIn(page, "e2e-report@example.test");
  await helper("/unlock", { userId, attemptId: attempt.id });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/results/${attempt.id}`);
    await expect(page.getByRole("heading", { name: new RegExp(`of ${TOTAL} questions correct`) })).toBeVisible();
    await expect(page.locator(".rp-bars li")).toHaveCount(6);
    await expect(page.getByText(/not an IQ score, a percentile or a ranking/)).toBeVisible();
    await expectNoOverflow(page, `report @${width}`);
  }
  await page.goto(`/he/results/${attempt.id}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".rp-bars li")).toHaveCount(6);
  await expectNoOverflow(page, "report he");
  expect(errors).toEqual([]);
});

test("a memory board interrupted by hiding the page is voided and the attempt goes on", async ({ page }) => {
  await startAssessment(page);
  const show = page.getByRole("button", { name: "Show the board" });
  for (let i = 0; i < TOTAL && !(await show.isVisible().catch(() => false)); i++) {
    const practice = page.getByRole("button", { name: /Try a practice board/ });
    if (await practice.isVisible().catch(() => false)) {
      await practice.click();
      await page.locator(".as-choice").first().waitFor();
      await page.locator(".as-choice input").first().check();
      await page.getByRole("button", { name: "Confirm answer" }).click();
      await page.getByRole("button", { name: "Continue to the assessment" }).click();
      continue;
    }
    await answerStep(page);
  }
  const counter = await page.locator(".as-counter").textContent();
  await show.click();
  await expect(page.getByText("Watch the board…")).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText(/memory board was interrupted, so it won't count/)).toBeVisible();
  await expect(page.locator(".as-counter")).not.toHaveText(counter);
});

test("a reload resumes at the same question", async ({ page }) => {
  await startAssessment(page);
  await answerStep(page);
  await answerStep(page);
  await expect(page.locator(".as-counter")).toHaveText(`Question 3 of ${TOTAL}`);
  await page.reload();
  await expect(page.getByText(`You've answered 2 of ${TOTAL} questions.`)).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".as-counter")).toHaveText(`Question 3 of ${TOTAL}`);
});

test("questions can be answered with the keyboard alone", async ({ page }) => {
  await startAssessment(page);
  const first = page.locator(".as-choice input").first();
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".as-choice input").nth(1)).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(page.locator(".as-counter")).toHaveText(`Question 2 of ${TOTAL}`);
});

test("an explicit language choice redirects an unprefixed URL, never a prefixed one", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("iqsona.lang", "he"));
  await page.goto("/quiz");
  await expect(page).toHaveURL(/\/he\/quiz$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.goto("/es/");
  await expect(page).toHaveURL(/\/es\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});

test("a report needs the signed-in owner", async ({ page }) => {
  await page.goto("/results/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Log in to see your report" })).toBeVisible();
  await signIn(page, "someone-else@example.test");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Report not found" })).toBeVisible();
});
