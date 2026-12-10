/**
 * PRODUCTION SMOKE (browser), safe on a live deployment: creates no suppliers, invoices or payments.
 * Its only writes are the scanner's cursor (and anything genuinely found on-chain).
 *   BASE=https://<your-app>.vercel.app SHOTS=<dir> npx tsx tests/e2e/smoke-prod.ts
 */
import { chromium, type Page } from "playwright";
import { demoAs } from "./demo-login";

const BASE = process.env.BASE;
if (!BASE) throw new Error("Set BASE to the deployed URL");
const SHOTS = process.env.SHOTS;
const PROOF_TX = "0x7d87f154183d032d9b3768dbf1294ff839c877ecdc2ca230fb855cb839719704";

let step = 0;
async function check(page: Page, name: string, cond: boolean | Promise<boolean>) {
  const ok = await cond;
  step++;
  console.log(`${ok ? "PASS" : "FAIL"} ${String(step).padStart(2)} ${name}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/prod-${String(step).padStart(2, "0")}.png`, fullPage: true });
  if (!ok) process.exitCode = 1;
}
// Waits up to 15 s: production streams pages, so content can arrive after the load event.
const has = (page: Page, text: string | RegExp) => page.getByText(text).first().waitFor({ timeout: 15000 }).then(() => true, () => false);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.goto(`${BASE}/`);
  await check(page, "landing page renders with sign up and demo", has(page, "Try the demo, no sign-up"));
  await demoAs(page, BASE, "operator");
  await page.goto(`${BASE}/dashboard`);
  await check(page, "overview renders with totals and the demo guide", (async () =>
    (await has(page, "Total payable")) && (await has(page, /Demo guide/)))());

  for (const [path, text] of [["/suppliers", "Suppliers"], ["/invoices", "Invoices"], ["/payments", "Payments"],
    ["/reconciliation", "Reconciliation"], ["/audit", "Audit trail"]] as const) {
    await page.goto(`${BASE}${path}`);
    await check(page, `${path} renders`, has(page, text));
  }

  await page.goto(`${BASE}/proof`);
  await check(page, "proof page renders wallet connect", has(page, /Connect|wallet/i));

  await page.goto(`${BASE}/exceptions`);
  await page.click('button:has-text("Scan Aevum now")');
  await page.waitForSelector("text=/Scanned Aevum|Nothing to scan|went wrong|Could not/", { timeout: 60_000 });
  const scan = await page.locator("form p").first().innerText();
  console.log("   scan:", scan);
  await check(page, "Scan Aevum now completes against live Aevum", /Scanned Aevum|Nothing to scan/.test(scan));

  await page.goto(`${BASE}/assistant?q=${encodeURIComponent("What needs attention right now?")}`);
  const engine = await page.locator("text=/^(Groq|Claude|Rules engine)/").first().innerText().catch(() => "?");
  const notice = await page.locator("p.bg-warn-tint").first().innerText().catch(() => "");
  console.log("   assistant engine:", engine, notice ? `| notice: ${notice}` : "");
  await check(page, "assistant answers via Groq with no fallback notice", engine.startsWith("Groq") && !notice);

  await page.goto(`${BASE}/assistant?q=${encodeURIComponent(`Check ${PROOF_TX}`)}`);
  await check(page, "proof tx verified on Aevum, reported verbatim", has(page, /is confirmed on Aevum at block 5335802/));

  await page.goto(`${BASE}/assistant?q=${encodeURIComponent("Mark INV-2026-001 as paid")}`);
  await check(page, "assistant refuses an action request (deterministic text)", (async () =>
    (await has(page, /I can't do that\. The assistant is read-only/)) && (await has(page, "No records needed.")))());

  await check(page, "no client-side JavaScript errors", errors.length === 0);
  if (errors.length) console.log("   errors:", errors.slice(0, 3));
} finally {
  await browser.close();
}
