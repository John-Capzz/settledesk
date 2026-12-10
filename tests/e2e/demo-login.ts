/** Sign in as a demo profile through the real "Try the demo" flow, then hop to the approver if asked. */
import type { Page } from "playwright";

export async function demoAs(page: Page, base: string, role: "operator" | "approver") {
  await page.context().clearCookies();
  await page.goto(`${base}/`);
  await page.click('button:has-text("Try the demo, no sign-up")');
  await page.waitForURL(/\/dashboard$/);
  await page.waitForSelector("text=Good to see you", { timeout: 30000 });
  if (role === "approver") {
    await page.click('[data-tour="user-menu"]');
    await page.click('button:has-text("Switch to Daniel (Approver)")');
    await page.waitForSelector("text=Good to see you, Daniel", { timeout: 30000 });
  }
}
