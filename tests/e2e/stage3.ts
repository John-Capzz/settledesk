/**
 * LOCAL E2E (browser): supplier → wallet → invoice → submit → maker-checker → approve → wallet change.
 * Run against an isolated server: PGLITE_DIR=./.data/e2e npx next start -p 3124
 *   BASE=http://localhost:3124 SHOTS=<dir> npx tsx tests/e2e/stage3.ts
 */
import { chromium, type Page } from "playwright";
import { demoAs } from "./demo-login";

const BASE = process.env.BASE ?? "http://localhost:3124";
const SHOTS = process.env.SHOTS;
const W1 = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";
const W2 = "0x2E802a6216eE91624868F0C660156662ab223a14";
const tag = Date.now().toString().slice(-6);

let step = 0;
async function check(page: Page, name: string, cond: boolean | Promise<boolean>) {
  const ok = await cond;
  step++;
  console.log(`${ok ? "PASS" : "FAIL"} ${String(step).padStart(2)} ${name}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, "0")}.png`, fullPage: true });
  if (!ok) { process.exitCode = 1; }
}
const has = (page: Page, text: string | RegExp) => page.getByText(text).first().isVisible().catch(() => false);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
try {
  await demoAs(page, BASE, "operator");
  await page.goto(`${BASE}/suppliers/new`);
  await page.fill('input[name="name"]', `GlobalParts Ltd ${tag}`);
  await page.fill('input[name="country"]', "Germany");
  await page.fill('input[name="contactEmail"]', "ap@globalparts.example");
  await page.fill('input[name="walletAddress"]', "0x123");
  await page.click('button:has-text("Register supplier")');
  await check(page, "invalid wallet rejected with message", (async () => { await page.waitForTimeout(800); return has(page, /valid 0x wallet/); })());

  await page.fill('input[name="walletAddress"]', W1);
  await page.fill('input[name="walletNote"]', "Confirmed by phone with AP team");
  await page.click('button:has-text("Register supplier")');
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await check(page, "supplier created, approved wallet shown", has(page, W1));
  const supplierUrl = page.url();

  await page.click('a:has-text("New invoice")');
  await page.fill('input[name="reference"]', `INV-2026-${tag}`);
  await page.fill('input[name="amount"]', "2.50");
  await page.fill('input[name="dueDate"]', "2026-12-31");
  await page.fill('textarea[name="description"]', "Brake assemblies, PO-778");
  await page.click('button:has-text("Create draft invoice")');
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
  await check(page, "invoice created as draft with exact amount", (async () => (await has(page, "2.50")) && (await has(page, "Draft")))());
  const invoiceUrl = page.url();

  await page.click('button:has-text("Submit for approval")');
  await page.waitForTimeout(800);
  await check(page, "submitted; operator cannot approve", (async () => (await has(page, "Awaiting approval")) && (await has(page, /Waiting for an approver/)))());

  await demoAs(page, BASE, "approver");
  await page.goto(invoiceUrl);
  await page.fill('input[name="note"] >> nth=0', "Matches PO-778 and goods receipt");
  await page.click('button:has-text("Approve payment")');
  await page.waitForTimeout(1000);
  await check(page, "approver approved; pay step offered", (async () => (await has(page, "Approved")) && (await has(page, /Review & pay/)))());

  await page.goto(supplierUrl);
  await page.click('summary:has-text("Change approved wallet")');
  await page.fill('form:has(button:has-text("Change wallet")) input[name="address"]', W2);
  await page.fill('form:has(button:has-text("Change wallet")) input[name="reason"]', "Supplier letter 2026-12-09, confirmed by phone");
  await page.click('button:has-text("Change wallet")');
  await page.waitForTimeout(1000);
  await check(page, "wallet changed; re-approval required message", has(page, /Re-approval now required/));

  await page.goto(invoiceUrl);
  await check(page, "invoice back to awaiting approval after wallet change",
    page.getByText("Awaiting approval").first().waitFor({ timeout: 10000 }).then(() => true, () => false));

  await page.goto(`${BASE}/audit`);
  await check(page, "audit trail records lifecycle", (async () =>
    (await has(page, /Changed approved wallet/)) && (await has(page, /Approved INV-2026-/)) && (await has(page, /Created invoice INV-2026-/)))());

  await page.goto(`${BASE}/dashboard`);
  await check(page, "overview shows payable from records", has(page, "Total payable"));
} finally {
  await browser.close();
}
