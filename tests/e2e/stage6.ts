/**
 * LOCAL E2E (browser): read-only assistant (rules engine; no AI key needed).
 * Run after stage5.ts on the same server so demo scenarios exist:
 *   BASE=http://localhost:3124 SHOTS=<dir> npx tsx tests/e2e/stage6.ts
 * The tx-hash step reads the LIVE Aevum RPC (read-only) for the Stage 2 proof-of-life transaction.
 */
import { chromium, type Page } from "playwright";
import { demoAs } from "./demo-login";

const BASE = process.env.BASE ?? "http://localhost:3124";
const SHOTS = process.env.SHOTS;
const PROOF_TX = "0x7d87f154183d032d9b3768dbf1294ff839c877ecdc2ca230fb855cb839719704";

let step = 0;
async function check(page: Page, name: string, cond: boolean | Promise<boolean>) {
  const ok = await cond;
  step++;
  console.log(`${ok ? "PASS" : "FAIL"} ${String(step).padStart(2)} ${name}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/s6-${String(step).padStart(2, "0")}.png`, fullPage: true });
  if (!ok) process.exitCode = 1;
}
const has = (page: Page, text: string | RegExp) => page.getByText(text).first().isVisible().catch(() => false);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
try {
  await demoAs(page, BASE, "operator");
  await page.goto(`${BASE}/dashboard`);
  await page.fill('input[name="q"]', "Why isn't DEMO-PART-01 reconciled?");
  await page.press('input[name="q"]', "Enter");
  await page.waitForURL(/\/assistant\?q=/);
  await check(page, "hero question answered with diagnosis and next step", (async () =>
    (await has(page, /partially paid/)) && (await has(page, /Next step:/)) && (await has(page, /Looked at:/)))());

  await page.click('a:has-text("Open DEMO-PART-01")');
  await page.waitForURL(/\/invoices\//);
  await check(page, "answer links to the invoice it cites",
    page.getByRole("heading", { name: "DEMO-PART-01" }).waitFor({ timeout: 15000 }).then(() => true, () => false));

  await page.goto(`${BASE}/assistant`);
  await page.click('a:has-text("What needs attention right now?")');
  await page.waitForURL(/q=What/);
  await check(page, "example chip lists open exceptions", has(page, /need a human decision/));

  await page.goto(`${BASE}/assistant?q=${encodeURIComponent("Mark DEMO-OVR-01 as paid")}`);
  await check(page, "action request refused; read-only", (async () => (await has(page, /I can't do that/)) && (await has(page, "No records needed.")))());

  await page.goto(`${BASE}/assistant?q=${encodeURIComponent(`Check ${PROOF_TX}`)}`);
  await check(page, "tx hash verified live on Aevum", has(page, /confirmed on Aevum at block 5335802/));
} finally {
  await browser.close();
}
