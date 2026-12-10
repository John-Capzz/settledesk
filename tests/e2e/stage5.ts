/**
 * LOCAL E2E (browser): exception centre. Loads labelled demo scenarios, then works an overpayment
 * exception through maker-checker: operator is refused, approver resolves, invoice becomes paid.
 * Needs a server with a FRESH database (demo scenarios load once):
 *   PGLITE_DIR=./.data/e2e-s5 npx next start -p 3124
 *   BASE=http://localhost:3124 SHOTS=<dir> npx tsx tests/e2e/stage5.ts
 */
import { chromium, type Page } from "playwright";
import { demoAs } from "./demo-login";

const BASE = process.env.BASE ?? "http://localhost:3124";
const SHOTS = process.env.SHOTS;

let step = 0;
async function check(page: Page, name: string, cond: boolean | Promise<boolean>) {
  const ok = await cond;
  step++;
  console.log(`${ok ? "PASS" : "FAIL"} ${String(step).padStart(2)} ${name}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/s5-${String(step).padStart(2, "0")}.png`, fullPage: true });
  if (!ok) process.exitCode = 1;
}
const has = (page: Page, text: string | RegExp) => page.getByText(text).first().isVisible().catch(() => false);

async function setActor(page: Page, label: string) {
  await demoAs(page, BASE, /Approver/.test(label) ? "approver" : "operator");
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
try {
  await page.goto(`${BASE}/exceptions`);
  await setActor(page, "Maya Chen · Operator");
  await page.goto(`${BASE}/exceptions`);
  await page.waitForSelector("h1");
  if (await page.locator('button:has-text("Load demo scenarios")').count()) { // already loaded when accounts.ts ran first
    await page.click('button:has-text("Load demo scenarios")');
    await page.waitForTimeout(4000);
  }
  await check(page, "demo scenarios loaded", (async () => (await has(page, /Loaded 7 labelled demo scenarios/)) || (await has(page, /Demo scenarios are loaded/)))());

  await page.goto(`${BASE}/exceptions`);
  const kinds = ["Overpayment on DEMO-OVR-01", "Partial payment on DEMO-PART-01", "Duplicate payment on DEMO-DUP-01",
    "Payment for DEMO-WRG-01 sent to unapproved wallet", "Payment for DEMO-REV-01 failed on-chain"];
  let all = true;
  for (const k of kinds) if (!(await has(page, k))) { console.log("   missing:", k); all = false; }
  await check(page, "exception list shows each scenario", all && (await has(page, "Sync failure")) && (await has(page, "Unmatched transfer")));

  await page.click('a:has-text("Overpayment on DEMO-OVR-01")');
  await page.waitForURL(/\/exceptions\/EXC-/);
  const excUrl = page.url();
  await check(page, "detail shows evidence and recommended action", (async () =>
    (await has(page, "Recommended action")) && (await has(page, /simulated chain/)) && (await page.locator('a[href*="explorer-test.qday.info/tx"]').count()) === 0)());

  await page.selectOption('select[name="to"]', "resolved");
  await page.fill('textarea[name="note"] >> nth=0', "Supplier will credit the 0.40 excess against the next invoice.");
  await page.click('button:has-text("Update status")');
  await page.waitForTimeout(1200);
  await check(page, "operator cannot resolve a blocking exception", has(page, /Only an approver can resolve/));

  await setActor(page, "Daniel Okafor · Approver");
  await page.goto(excUrl);
  await page.selectOption('select[name="to"]', "resolved");
  await page.fill('textarea[name="note"] >> nth=0', "Supplier will credit the 0.40 excess against the next invoice.");
  await page.click('button:has-text("Update status")');
  await page.waitForTimeout(1500);
  await page.goto(excUrl);
  await check(page, "approver resolves; note and history recorded", (async () =>
    (await has(page, "Resolution")) && (await has(page, /exception\.status_changed/)))());

  await page.click('a:has-text("DEMO-OVR-01")');
  await page.waitForURL(/\/invoices\//);
  await check(page, "invoice is paid once the overpayment is resolved",
    page.getByText(/^Paid$/).first().waitFor({ timeout: 15000 }).then(() => true, () => false));

  await page.goto(`${BASE}/exceptions?show=resolved`);
  await check(page, "resolved filter shows it", has(page, "Overpayment on DEMO-OVR-01"));

  await page.goto(`${BASE}/audit`);
  await check(page, "audit trail records the decision", has(page, /open → resolved/));
} finally {
  await browser.close();
}
