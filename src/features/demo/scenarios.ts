/**
 * DEMO exception scenarios. Deterministic fixtures for cases that are hard to reproduce with ~5 faucet tUSD8.
 *
 * Runs the REAL services (payments, verification, reconciliation engine, scanner) against an in-process
 * FIXTURE chain. Every record is flagged is_demo and shown with a Demo tag; fixture hashes are synthetic
 * (keccak of a label) and are never linked to the explorer or presented as Aevum evidence.
 */
import { encodeAbiParameters, keccak256, pad, toHex, TransactionNotFoundError, TransactionReceiptNotFoundError, type Hex, type Log } from "viem";
import { DEMO_ACTORS, DEMO_WORKSPACE_ID } from "@/lib/actor";
import type { Db } from "@/lib/database/driver";
import { TRANSFER_TOPIC, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import { DomainError } from "@/lib/errors";
import { changeWallet, createSupplier } from "@/features/suppliers/service";
import { approveInvoice, createInvoice, submitForApproval } from "@/features/invoices/service";
import { attachTxHash, NOT_FOUND_GRACE_MS, preparePayment, processAttempt } from "@/features/payments/service";
import { scanSupplierTransfers, type LogReader, type TransferLog } from "@/features/reconciliation/scanner";

const [operator, approver] = DEMO_ACTORS as [typeof DEMO_ACTORS[0], typeof DEMO_ACTORS[0]];
const OLD_WALLET = "0x5EED000000000000000000000000000000000004";
const WALLET = "0x5eEd000000000000000000000000000000000003";
const PAYER = "0x5eED0000000000000000000000000000000000aA";
const OUTSIDER = "0x5EEd0000000000000000000000000000000000bB";
const BH = ("0x" + "de".repeat(32)) as Hex;

function fixtureChain() {
  const receipts = new Map<string, { status: "success" | "reverted"; from: string; to: string; value: bigint } | "missing">();
  const logs: TransferLog[] = [];
  const reader: LogReader = {
    getChainId: async () => 44005,
    getBlockNumber: async () => 900_100n,
    getBlockTimestamp: async () => BigInt(Math.floor(Date.now() / 1000)), // fixture blocks are "now"
    async getTransactionReceipt({ hash }) {
      const r = receipts.get(hash);
      if (!r || r === "missing") throw new TransactionReceiptNotFoundError({ hash });
      const l = r.status === "success" ? [{
        address: TUSD8_ADDRESS, topics: [TRANSFER_TOPIC, pad(r.from as Hex), pad(r.to as Hex)],
        data: encodeAbiParameters([{ type: "uint256" }], [r.value]), logIndex: 0, blockNumber: 900_000n, blockHash: BH,
        transactionHash: hash, transactionIndex: 0, removed: false,
      } as Log] : [];
      return { status: r.status, blockNumber: 900_000n, blockHash: BH, from: r.from as Hex, to: TUSD8_ADDRESS, logs: l };
    },
    async getTransaction({ hash }) { throw new TransactionNotFoundError({ hash }); },
    async getLogs({ args, fromBlock, toBlock }) {
      const want = args.to.map((a) => a.toLowerCase());
      return logs.filter((l) => l.blockNumber >= fromBlock && l.blockNumber <= toBlock && want.includes(l.args.to.toLowerCase()));
    },
  };
  return { reader, receipts, logs };
}

const fixtureHash = (label: string) => keccak256(toHex(`settledesk-demo-fixture:${label}`));

export async function demoScenariosLoaded(db: Db): Promise<boolean> {
  return (await db.query(`select 1 from suppliers where is_demo and name = 'Harbor Logistics BV' and workspace_id = $1`, [DEMO_WORKSPACE_ID])).length > 0;
}

export async function loadDemoScenarios(db: Db): Promise<string[]> {
  if (await demoScenariosLoaded(db)) throw new DomainError("Demo scenarios are already loaded.");
  const { reader, receipts, logs } = fixtureChain();
  const done: string[] = [];

  const s = await createSupplier(db, operator, {
    name: "Harbor Logistics BV", country: "Netherlands", contactName: "Sanne de Vries", contactEmail: "ap@harbor-logistics.example",
    walletAddress: OLD_WALLET, walletNote: "DEMO: synthetic address",
  }, { isDemo: true });
  await changeWallet(db, approver, s.id, WALLET, "DEMO: supplier moved to a new wallet; old one revoked");

  const invoice = async (ref: string, amount: string, description: string) => {
    const inv = await createInvoice(db, operator, { supplierId: s.id, reference: ref, amount, description }, { isDemo: true });
    await submitForApproval(db, operator, inv.id);
    await approveInvoice(db, approver, inv.id, "DEMO approval");
    return inv.id;
  };
  const pay = async (invId: string, label: string, onChain: { status?: "success" | "reverted" | "missing"; to?: string; value?: bigint }, amount?: string, now?: number) => {
    const plan = await preparePayment(db, operator, invId, { payer: PAYER, amount });
    const h = fixtureHash(label);
    receipts.set(h, onChain.status === "missing" ? "missing" : { status: onChain.status ?? "success", from: PAYER, to: onChain.to ?? plan.recipient, value: onChain.value ?? BigInt(plan.amount) });
    await attachTxHash(db, operator, plan.attemptId, h);
    await processAttempt(db, reader, plan.attemptId, now);
    return { plan, h };
  };

  // 1. Overpayment
  const ovr = await invoice("DEMO-OVR-01", "2.00", "Freight Rotterdam to Hamburg");
  await pay(ovr, "overpayment", {}, "2.40");
  done.push("Overpayment: DEMO-OVR-01 paid 2.40 against 2.00");

  // 2. Partial payment
  const part = await invoice("DEMO-PART-01", "2.00", "Warehousing, November");
  await pay(part, "partial", {}, "0.80");
  done.push("Partial payment: DEMO-PART-01 paid 0.80 of 2.00");

  // 3. Duplicate: first tx not found -> user pays again -> first tx lands later
  const dup = await invoice("DEMO-DUP-01", "1.50", "Customs brokerage");
  const late = Date.now() + NOT_FOUND_GRACE_MS + 60_000;
  const first = await pay(dup, "duplicate-first", { status: "missing" }, undefined, late);
  await pay(dup, "duplicate-second", {});
  receipts.set(first.h, { status: "success", from: PAYER, to: WALLET, value: 1_500_000n });
  await processAttempt(db, reader, first.plan.attemptId, late);
  done.push("Duplicate: DEMO-DUP-01 paid twice after a 'missing' transaction confirmed late");

  // 4. Wrong recipient: sent to the supplier's REVOKED former wallet
  const wrg = await invoice("DEMO-WRG-01", "3.00", "Container demurrage");
  await pay(wrg, "wrong-recipient", { to: OLD_WALLET });
  done.push("Wrong recipient: DEMO-WRG-01 sent to the revoked former wallet");

  // 5. Reverted transaction
  const rev = await invoice("DEMO-REV-01", "0.90", "Pallet fees");
  await pay(rev, "reverted", { status: "reverted" });
  done.push("Failed transaction: DEMO-REV-01 reverted on-chain");

  // 6. Application sync failure: signed and confirmed, but the hash never reached SettleDesk
  const sync = await invoice("DEMO-SYNC-01", "1.20", "Inland trucking");
  await preparePayment(db, operator, sync, { payer: PAYER });
  logs.push({ transactionHash: fixtureHash("sync-failure"), logIndex: 0, blockNumber: 900_010n, blockHash: BH, args: { from: PAYER, to: WALLET, value: 1_200_000n } });

  // 7. Unmatched: money arrives at the supplier from an unknown payer
  logs.push({ transactionHash: fixtureHash("unmatched"), logIndex: 0, blockNumber: 900_020n, blockHash: BH, args: { from: OUTSIDER, to: WALLET, value: 350_000n } });

  await scanSupplierTransfers(db, reader, { isDemo: true, fromBlock: 900_000n, workspaceId: DEMO_WORKSPACE_ID });
  done.push("Sync failure: DEMO-SYNC-01 recovered from chain evidence by the scanner");
  done.push("Unmatched transfer: 0.35 received by Harbor Logistics from an unknown payer");
  return done;
}
