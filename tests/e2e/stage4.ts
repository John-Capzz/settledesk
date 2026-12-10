/**
 * LOCAL FORK E2E (browser): the real "Review & pay" UI against an anvil fork of Aevum testnet that runs the
 * real tUSD8 contract under chain id 44005. A mock EIP-1193 wallet forwards to the fork using anvil account
 * impersonation, so no private key exists anywhere. This is NOT live Aevum evidence.
 *
 * Setup (see docs/aevum-test.md, "Local fork E2E"):
 *   anvil --fork-url https://rpc-test.qday.info --hardfork shanghai --chain-id 44005 --port 8556
 *   (fund FORK_PAYER with tUSD8 via the master-minter impersonation, as in the starter kit's `make deal`)
 *   NEXT_DIST_DIR=.next-fork NEXT_PUBLIC_AEVUM_RPC_URL=http://127.0.0.1:8556 npx next build
 *   NEXT_DIST_DIR=.next-fork NEXT_PUBLIC_AEVUM_RPC_URL=http://127.0.0.1:8556 PGLITE_DIR=./.data/e2e-fork npx next start -p 3125
 *   BASE=http://localhost:3125 npx tsx tests/e2e/stage4.ts
 */
import { chromium, type Page } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3125";
const FORK = process.env.FORK_RPC ?? "http://127.0.0.1:8556";
const SHOTS = process.env.SHOTS;
const PAYER = "0x00000000000000000000000000000000E2E0FA11";
const SUPPLIER = "0x" + Date.now().toString(16).padStart(40, "0").slice(-40);
const tag = Date.now().toString().slice(-6);

let step = 0;
async function check(page: Page, name: string, cond: boolean | Promise<boolean>) {
  const ok = await cond;
  step++;
  console.log(`${ok ? "PASS" : "FAIL"} ${String(step).padStart(2)} ${name}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, "0")}.png`, fullPage: true });
  if (!ok) process.exitCode = 1;
}
const has = (page: Page, text: string | RegExp) => page.getByText(text).first().isVisible().catch(() => false);
const rpc = (method: string, params: unknown[] = []) =>
  fetch(FORK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());

/** Mock injected wallet. Starts on the WRONG chain (1) to exercise the switch flow; remembers the switch like a real wallet. */
const walletScript = `(() => {
  const RPC = ${JSON.stringify(FORK)}, ACCOUNT = ${JSON.stringify(PAYER)};
  let chainId = sessionStorage.getItem("mockChain") || "0x1"; const ls = {};
  const emit = (e, v) => (ls[e] || []).forEach((f) => f(v));
  async function rpc(method, params) {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }) });
    const j = await r.json();
    if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
    return j.result;
  }
  window.ethereum = {
    isSettleDeskTestWallet: true,
    async request({ method, params = [] }) {
      switch (method) {
        case "eth_requestAccounts": case "eth_accounts": return [ACCOUNT];
        case "eth_chainId": return chainId;
        case "net_version": return String(parseInt(chainId, 16));
        case "wallet_switchEthereumChain": chainId = params[0].chainId; sessionStorage.setItem("mockChain", chainId); emit("chainChanged", chainId); return null;
        case "wallet_addEthereumChain": return null;
        case "wallet_requestPermissions": case "wallet_getPermissions": return [{ parentCapability: "eth_accounts" }];
        case "eth_sendTransaction": {
          if (window.__rejectNext) { window.__rejectNext = false; const e = new Error("User rejected the request."); e.code = 4001; throw e; }
          const tx = { ...params[0], from: ACCOUNT };
          // Simulated on-chain failure: same transfer() call but an amount far above the balance, with fixed gas so it is mined and reverts.
          if (window.__forceRevertNext) { window.__forceRevertNext = false; tx.data = tx.data.slice(0, 74) + "f".repeat(64); tx.gas = "0x30000"; }
          return rpc("eth_sendTransaction", [tx]);
        }
        default: return rpc(method, params);
      }
    },
    on(e, f) { (ls[e] ||= []).push(f); },
    removeListener(e, f) { ls[e] = (ls[e] || []).filter((x) => x !== f); },
  };
})();`;

async function setupInvoice(page: Page, ref: string, amount: string): Promise<string> {
  await page.goto(`${BASE}/invoices/new`);
  const opt = await page.locator(`select[name="supplierId"] option:has-text("E2E Supplier ${tag}")`).getAttribute("value");
  await page.selectOption('select[name="supplierId"]', opt!);
  await page.fill('input[name="reference"]', ref);
  await page.fill('input[name="amount"]', amount);
  await page.click('button:has-text("Create draft invoice")');
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
  const url = page.url();
  await page.click('button:has-text("Submit for approval")');
  await page.waitForTimeout(600);
  await setActor(page, "Daniel Okafor (Finance Approver)");
  await page.goto(url);
  await page.click('button:has-text("Approve payment")');
  await page.waitForTimeout(800);
  await setActor(page, "Maya Chen (Finance Operator)");
  return url;
}

async function setActor(page: Page, label: string) {
  // Switcher auto-submits on change; option labels are "Name · Role".
  const [name, role] = [label.replace(/ \(.*\)/, ""), /Approver/.test(label) ? "Approver" : "Operator"];
  await page.selectOption('select[name="actorId"]', { label: `${name} · ${role}` });
  await page.waitForTimeout(1200);
}

/** Pay from the open pay page; mine blocks so the server sees >= 3 confirmations. */
async function clickPayAndSettle(page: Page) {
  await page.locator('button:has-text("Pay ")').first().click();
  const mining = setInterval(() => void rpc("anvil_mine", ["0x1"]), 700);
  try {
    await page.waitForSelector("text=/View invoice|You rejected/", { timeout: 60_000 });
  } finally {
    clearInterval(mining);
  }
}

// The mock wallet sends from PAYER through anvil impersonation (no private key anywhere).
await rpc("anvil_impersonateAccount", [PAYER]);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
await ctx.addInitScript(walletScript);
const page = await ctx.newPage();
try {
  // Supplier with approved wallet
  await page.goto(`${BASE}/suppliers/new`);
  await page.fill('input[name="name"]', `E2E Supplier ${tag}`);
  await page.fill('input[name="country"]', "Germany");
  await page.fill('input[name="walletAddress"]', SUPPLIER);
  await page.click('button:has-text("Register supplier")');
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);

  // 1. Exact payment, including wrong-network handling
  const inv1 = await setupInvoice(page, `INV-E2E-${tag}-1`, "2.50");
  await page.goto(`${inv1}/pay`);
  await check(page, "pay page: wallet not connected blocks payment", (async () => await page.locator('button:has-text("Pay 2.50 tUSD8")').isDisabled())());
  await page.click('button:has-text("Connect")');
  await page.waitForTimeout(800);
  await check(page, "wrong network detected (chain 1), switch offered", has(page, "Switch network"));
  await page.click('button:has-text("Switch network")');
  await page.waitForTimeout(1500);
  await check(page, "after switch: all pre-flight checks pass, Pay enabled", (async () => await page.locator('button:has-text("Pay 2.50 tUSD8")').isEnabled())());
  await clickPayAndSettle(page);
  await check(page, "exact payment confirmed and reconciled", (async () => (await has(page, "Confirmed")) && (await has(page, "Exact")))());
  await page.goto(inv1);
  await check(page, "invoice is Paid with 2.50 verified settled", (async () => (await has(page, "Paid")) && (await page.locator("text=Settled. Verified on-chain and reconciled.").isVisible()))());

  // 2. Deliberate partial payment
  const inv2 = await setupInvoice(page, `INV-E2E-${tag}-2`, "2.50");
  await page.goto(`${inv2}/pay`);
  await page.waitForTimeout(1200);
  await page.check('input[type="checkbox"]');
  await page.fill('input[placeholder="2.50"]', "1.00");
  await check(page, "custom amount warns about partial payment exception", has(page, /partial payment exception/));
  await clickPayAndSettle(page);
  await check(page, "partial payment verified with Partial outcome", has(page, "Partial"));
  await page.goto(inv2);
  await check(page, "invoice is Partially paid, 1.50 outstanding", (async () => (await has(page, "Partially paid")) && (await has(page, "1.50")))());

  // 3. Wallet rejection
  const inv3 = await setupInvoice(page, `INV-E2E-${tag}-3`, "1.00");
  await page.goto(`${inv3}/pay`);
  await page.waitForTimeout(1200);
  await page.evaluate(() => { (window as unknown as { __rejectNext: boolean }).__rejectNext = true; });
  await clickPayAndSettle(page);
  await check(page, "wallet rejection: nothing sent, attempt cancelled", has(page, /You rejected the request/));
  await page.goto(inv3);
  await check(page, "rejected payment leaves invoice Approved and payable", has(page, /Review & pay/));

  // 4. On-chain revert
  await page.goto(`${inv3}/pay`);
  await page.waitForTimeout(1200);
  await page.evaluate(() => { (window as unknown as { __forceRevertNext: boolean }).__forceRevertNext = true; });
  await clickPayAndSettle(page);
  await check(page, "reverted transaction detected from receipt", has(page, "Reverted"));
  await page.goto(inv3);
  await check(page, "after revert invoice remains payable, settled 0.00", (async () => (await has(page, /Review & pay/)) && (await has(page, "Reverted")))());

  await page.goto(`${BASE}/reconciliation`);
  await check(page, "reconciliation page lists exact, partial and reverted results", (async () =>
    (await has(page, /matches INV-E2E-.*exactly/)) && (await has(page, /remains due/)) && (await has(page, /reverted on-chain/)))());
  await page.goto(`${BASE}/payments`);
  await check(page, "payments page shows cancelled and reverted attempts", (async () => (await has(page, "Cancelled")) && (await has(page, "Reverted")))());
} finally {
  await browser.close();
}
