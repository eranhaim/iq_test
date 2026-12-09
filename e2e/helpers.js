import { expect } from "@playwright/test";

export const VIEWPORTS = [320, 375, 390, 768, 1024, 1440];

/** Calls the test-only helper server (throwaway database). */
export async function helper(path, body = {}) {
  const res = await fetch(`http://localhost:3101${path}`, { method: "POST", body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Signs the page's browser context in as `email`. */
export async function signIn(page, email) {
  const { token, userId } = await helper("/session", { email });
  await page.context().addCookies([{ name: "sid", value: token, url: "http://localhost:8100" }]);
  return userId;
}

/** No horizontal scrolling at the current viewport. */
export async function expectNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow ${label}`).toBeLessThanOrEqual(0);
}

/** Collects page errors and console errors (ignoring the dev server's own noise). */
export function watchErrors(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon|\[vite\]|Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

/**
 * Answers the current assessment step. Memory items: plays any practice,
 * shows the board, waits for the question. Picks the first choice.
 */
export async function answerStep(page) {
  const practice = page.getByRole("button", { name: /Try a practice board/ });
  if (await practice.isVisible().catch(() => false)) {
    await practice.click();
    await page.locator(".as-choice").first().waitFor({ timeout: 10_000 });
    await page.locator(".as-choice input").first().check();
    await page.getByRole("button", { name: "Confirm answer" }).click();
    await page.getByRole("button", { name: "Continue to the assessment" }).click();
  }
  const show = page.getByRole("button", { name: "Show the board" });
  if (await show.isVisible().catch(() => false)) {
    await show.click();
    await page.locator(".as-choice").first().waitFor({ timeout: 10_000 });
  }
  const before = await page.locator(".as-counter").textContent();
  await page.locator(".as-choice input").first().check();
  await page.getByRole("button", { name: "Confirm answer" }).click();
  // Wait for the next question (or the end of the assessment) before going on.
  await page.waitForFunction((b) => document.querySelector(".as-counter")?.textContent !== b, before);
}
