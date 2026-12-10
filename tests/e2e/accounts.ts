/**
 * LOCAL E2E (browser): demo guide + demo data → landing → sign up (operator) into an EMPTY private workspace →
 * tour → supplier → invoice (auto number) → submit → teammate invite → approver joins the workspace → approve →
 * operator pays queue; demo switching; supplier invite + portal; mobile hamburger menu. Run against an isolated server:
 *   PGLITE_DIR=./.data/e2e npx next start -p 3130
 *   BASE=http://localhost:3130 SHOTS=<dir> npx tsx tests/e2e/accounts.ts
 */
import { chromium, type Page } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3130";
const SHOTS = process.env.SHOTS;
const tag = Date.now().toString().slice(-6);
const W1 = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";
const year = new Date().getUTCFullYear();

let step = 0;
async function check(page: Page, name: string, cond: boolean | Promise<boolean>) {
  const ok = await cond;
  step++;
  console.log(`${ok ? "PASS" : "FAIL"} ${String(step).padStart(2)} ${name}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, "0")}.png`, fullPage: false });
  if (!ok) process.exitCode = 1;
}
const has = (page: Page, text: string | RegExp) => page.getByText(text).first().isVisible().catch(() => false);
const settle = (page: Page) => page.waitForLoadState("networkidle").catch(() => {});

async function signUp(page: Page, name: string, email: string, role: "operator" | "approver" | { invite: string }) {
  await page.goto(typeof role === "string" ? `${BASE}/signup` : role.invite.startsWith("http") ? role.invite : BASE + role.invite);
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "correct-horse-1");
  if (typeof role === "string") await page.check(`input[name="role"][value="${role}"]`);
  await page.click('button:has-text("Create account")');
  await page.waitForURL(/\/dashboard$/);
  await page.waitForSelector("text=Good to see you");
}
async function logOut(page: Page) {
  await page.click('[data-tour="user-menu"]');
  await page.click('button:has-text("Log out")');
  await page.waitForURL(`${BASE}/`);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await ctx.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  // Signed out: app pages send you to login; landing offers sign up / demo.
  await page.goto(`${BASE}/invoices`);
  await check(page, "signed-out visit to an app page redirects to login", page.url().endsWith("/login"));
  await page.goto(BASE);
  await check(page, "landing page with sign up and demo", (async () => (await has(page, "Create your free account")) && (await has(page, "Try the demo, no sign-up")))());
  const icon = await page.request.get(`${BASE}/icon.svg`);
  const og = await page.request.get(`${BASE}/opengraph-image`);
  await check(page, "favicon and link-preview image served", icon.ok() && og.ok() && (og.headers()["content-type"] ?? "").includes("image/png"));

  // Try the demo first: the demo guide opens once, and demo data exists that a new account must NOT see.
  await page.goto(BASE);
  await page.click('button:has-text("Try the demo, no sign-up")');
  await page.waitForURL(/\/dashboard$/);
  await check(page, "demo guide opens on the first demo visit", (async () => { await page.waitForSelector('[role="dialog"]', { timeout: 5000 }); return has(page, "Welcome to the SettleDesk demo"); })());
  await page.click('[role="dialog"] button:has-text("Next")');
  await check(page, "demo guide step 1 says how to create an invoice", has(page, "1. Create an invoice as Maya"));
  await page.click('button:has-text("Skip tour")');
  await check(page, "dashboard shows the Demo guide card", (async () => (await has(page, "Demo guide: pay a supplier in a few minutes")) && (await page.locator('[data-testid="demo-guide"] li').count()) === 6)());
  await page.goto(`${BASE}/exceptions`);
  if (await page.locator('button:has-text("Load demo scenarios")').count()) {
    await page.click('button:has-text("Load demo scenarios")');
    await page.waitForSelector("text=Loaded", { timeout: 60000 });
  }
  await page.goto(`${BASE}/invoices`);
  await check(page, "demo workspace holds the demo invoices", page.waitForSelector("text=DEMO-OVR-01", { timeout: 15000 }).then(() => true, () => false));
  await logOut(page);

  // Operator signs up; the tour starts automatically.
  await signUp(page, "Olivia Operator", `olivia${tag}@example.com`, "operator");
  await check(page, "tour opens for a new account", (async () => { await page.waitForSelector('[role="dialog"]', { timeout: 5000 }); return has(page, "Welcome to SettleDesk, Olivia"); })());
  for (let i = 0; i < 3; i++) await page.click('[role="dialog"] button:has-text("Next")');
  await check(page, "tour highlights the Invoices menu item", has(page, "2. Invoices"));
  await page.click('button:has-text("Skip tour")');
  await page.reload(); await settle(page);
  await check(page, "tour does not reopen after skipping", (async () => { await page.waitForTimeout(1200); return (await page.locator('[role="dialog"]').count()) === 0; })());
  await check(page, "operator dashboard shows the pay queue", has(page, "Approved and ready to pay"));
  await check(page, "a new account gets Getting started, not the demo guide", (async () => (await has(page, "Getting started")) && !(await has(page, "Demo guide")))());
  await check(page, "a new account's dashboard has no demo data", (async () => !(await has(page, /tagged Demo/)) && !(await has(page, "DEMO-")))());
  await page.goto(`${BASE}/invoices`); await page.waitForSelector("h1");
  await check(page, "a new account's invoice list is empty", (async () => !(await has(page, "DEMO-OVR-01")) && (await page.locator("tbody tr td:has-text('INV-')").count()) === 0)());
  await page.goto(`${BASE}/suppliers`); await page.waitForSelector("h1");
  await check(page, "a new account sees none of the demo suppliers", (async () => !(await has(page, "Harbor Logistics BV")))());
  await page.goto(`${BASE}/exceptions`); await page.waitForSelector("h1");
  await check(page, "a new account can't load demo scenarios", (async () => (await page.locator('button:has-text("Load demo scenarios")').count()) === 0)());

  // Supplier + invoice with the auto number.
  await page.goto(`${BASE}/suppliers/new`);
  await page.fill('input[name="name"]', `GlobalParts ${tag}`);
  await page.fill('input[name="country"]', "Finland");
  await page.fill('input[name="walletAddress"]', W1);
  await page.click('button:has-text("Register supplier")');
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierUrl = page.url();
  await page.click('a:has-text("New invoice")');
  const ref = await page.inputValue('input[name="reference"]');
  await check(page, `invoice number prefilled in series (${ref})`, /^INV-\d{4}-\d{3,}$/.test(ref) && ref.startsWith(`INV-${year}-`));
  await page.fill('input[name="amount"]', "2.50");
  await page.click('button:has-text("Create draft invoice")');
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
  const invoiceUrl = page.url();
  await page.click('button:has-text("Submit for approval")');
  await check(page, "submitted without freezing", (async () => { await page.waitForSelector("text=Awaiting approval", { timeout: 10000 }); return has(page, /Waiting for an approver/); })());
  // Back arrow: in-app history first, otherwise up one level.
  await page.goto(`${BASE}/invoices`);
  await page.locator(`a:has-text("${ref}")`).first().click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
  await page.click('button[aria-label="Go back to the previous page"]');
  await check(page, "back arrow returns to the previous page", page.waitForURL(/\/invoices$/, { timeout: 15000 }).then(() => true, () => false));
  const fresh = await ctx.newPage();
  await fresh.goto(`${invoiceUrl}/pay`);
  await fresh.click('button[aria-label="Go back to the previous page"]');
  await check(fresh, "back arrow on a directly opened page goes up one level", fresh.waitForURL(invoiceUrl, { timeout: 15000 }).then(() => true, () => false));
  await fresh.close();
  await page.goto(`${BASE}/dashboard`);
  await check(page, "no back arrow on the dashboard", (async () => { await page.waitForSelector("text=Good to see you"); return (await page.locator('button[aria-label="Go back to the previous page"]').count()) === 0; })());
  await page.goto(`${BASE}/invoices/new`);
  const ref2 = await page.inputValue('input[name="reference"]');
  await check(page, `next number increments (${ref} → ${ref2})`, Number(ref2.split("-")[2]) === Number(ref.split("-")[2]) + 1);

  // Invite the supplier to the portal.
  await page.goto(supplierUrl);
  await page.click('button:has-text("Create invite link")');
  const link = await page.locator('input[aria-label="Invite link"]').inputValue({ timeout: 10000 });
  await check(page, "supplier invite link created", link.includes("/signup?invite="));

  // Invite an approver into this workspace from the Team page.
  await page.goto(`${BASE}/team`);
  await page.selectOption('select[name="role"]', "approver");
  await page.click('button:has-text("Create invite link")');
  const teamLink = await page.locator('input[aria-label="Teammate invite link"]').inputValue({ timeout: 10000 });
  await check(page, "teammate invite link created", teamLink.includes("/signup?invite="));
  await logOut(page);

  // Approver joins through the invite and approves; the tour text is role-specific.
  await page.goto(teamLink.startsWith("http") ? teamLink : BASE + teamLink);
  await check(page, "teammate invite names the workspace and role", (async () => (await has(page, /Join .*workspace/)) && (await has(page, /invited as Finance Approver/)))());
  await signUp(page, "Aaron Approver", `aaron${tag}@example.com`, { invite: teamLink });
  await check(page, "approver tour text", (async () => { await page.waitForSelector('[role="dialog"]'); return has(page, /As an approver/); })());
  await page.click('button:has-text("Skip tour")');
  await check(page, "approver dashboard lists the invoice to approve", (async () => (await has(page, "Waiting for your approval")) && (await has(page, ref)))());
  await page.goto(invoiceUrl);
  await page.fill('input[name="note"] >> nth=0', "Matches PO");
  await page.click('button:has-text("Approve payment")');
  await check(page, "approved without freezing", (async () => { await page.waitForSelector("text=Review & pay", { timeout: 10000 }); return true; })());
  await logOut(page);

  // Operator logs back in: invoice is in the pay queue.
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="email"]', `OLIVIA${tag}@example.com`);
  await page.fill('input[name="password"]', "wrong-password");
  await page.click('button:has-text("Log in")');
  await check(page, "wrong password rejected", (async () => { await page.waitForTimeout(1500); return has(page, "Email or password is incorrect."); })());
  await page.fill('input[name="password"]', "correct-horse-1");
  await page.click('button:has-text("Log in")');
  await page.waitForURL(/\/dashboard$/);
  await page.waitForSelector("text=Good to see you");
  await check(page, "operator logs back in and sees the invoice ready to pay", (async () => (await has(page, ref)) && (await page.locator(`a[href$="/pay"]`).count()) > 0)());
  await logOut(page);

  // Supplier joins through the invite and sees the read-only portal only.
  await page.goto(link.startsWith("http") ? link : BASE + link);
  await check(page, "invite page names the supplier", has(page, `Join as GlobalParts ${tag}`));
  await page.fill('input[name="name"]', "Sam Supplier");
  await page.fill('input[name="email"]', `sam${tag}@example.com`);
  await page.fill('input[name="password"]', "correct-horse-1");
  await page.click('button:has-text("Create account")');
  await page.waitForURL(/\/portal$/);
  await page.waitForSelector("text=Supplier view · read-only");
  await check(page, "supplier portal shows their invoice", (async () => (await has(page, ref)) && (await has(page, "Supplier view · read-only")))());
  await page.goto(`${BASE}/invoices`);
  await check(page, "supplier cannot open payer pages", page.url().endsWith("/portal"));
  await logOut(page);

  // Demo: no account, switch Maya ⇄ Daniel from the user menu.
  await page.goto(BASE);
  await page.click('button:has-text("Try the demo, no sign-up")');
  await page.waitForURL(/\/dashboard$/);
  await page.waitForSelector("text=Good to see you");
  await check(page, "demo signs in as Maya; the demo guide doesn't reopen", (async () => (await has(page, "Good to see you, Maya")) && (await page.locator('[role="dialog"]').count()) === 0)());
  await page.click('[data-tour="user-menu"]');
  await page.click('button:has-text("Switch to Daniel (Approver)")');
  await check(page, "switched to Daniel", page.waitForSelector("text=Good to see you, Daniel", { timeout: 30000 }).then(() => true, () => false));
  await page.click('[data-tour="user-menu"]');
  await page.click('button:has-text("Show the demo guide")');
  await check(page, "demo guide can be reopened from the user menu", has(page, "Welcome to the SettleDesk demo"));
  await page.keyboard.press("Escape");

  // Mobile: hamburger menu.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/dashboard`);
  await check(page, "mobile: desktop nav hidden, menu button shown", (async () => !(await page.locator('nav[aria-label="Main"]').isVisible()) && (await page.locator('button[aria-label="Open menu"]').isVisible()))());
  await page.click('button[aria-label="Open menu"]');
  await check(page, "mobile: menu opens with grouped links", (async () => (await page.locator("#mobile-menu").isVisible()) && (await has(page, "Control & help")))());
  await page.locator("#mobile-menu").getByRole("link", { name: /Invoices/ }).click();
  await page.waitForURL(/\/invoices$/);
  await check(page, "mobile: navigating closes the menu", (async () => { await page.waitForTimeout(400); return (await page.locator("#mobile-menu").count()) === 0; })());

  await check(page, "no client-side errors", errors.length === 0);
  if (errors.length) console.log(errors);
} catch (e) {
  console.log("ERROR", e);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/error.png`, fullPage: true });
  process.exitCode = 1;
} finally {
  await browser.close();
}
