/** LOCAL + SIMULATED: chain scanner (sync failure, unmatched, idempotency) and exception workflow. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeAbiParameters, pad, TransactionNotFoundError, TransactionReceiptNotFoundError, type Hex, type Log } from "viem";
import { createTestDb, type Db } from "@/lib/database/driver";
import { DEMO_ACTORS } from "@/lib/actor";
import { TRANSFER_TOPIC, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import { createSupplier } from "@/features/suppliers/service";
import { approveInvoice, createInvoice, getInvoice, submitForApproval } from "@/features/invoices/service";
import { attachTxHash, cancelAttempt, preparePayment, processAttempt } from "@/features/payments/service";
import { scanSupplierTransfers, type LogReader, type TransferLog } from "@/features/reconciliation/scanner";
import { addExceptionNote, changeExceptionStatus, listExceptions } from "@/features/exceptions/service";

const [operator, approver] = DEMO_ACTORS as [typeof DEMO_ACTORS[0], typeof DEMO_ACTORS[0]];
const PAYER = "0x2E802a6216eE91624868F0C660156662ab223a14";
const SUPPLIER = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";
const STRANGER = "0x7777777777777777777777777777777777777777";

const logs: TransferLog[] = [];
/** Block → timestamp (s); blocks not listed are "now". */
const blockTimes = new Map<bigint, bigint>();
const receipts = new Map<string, { to: string; value: bigint; from: string }>();
let h = 0;
const hash = () => ("0x" + (0xabc000 + ++h).toString(16).padStart(64, "0")) as Hex;
const BH = ("0x" + "ee".repeat(32)) as Hex;

const reader: LogReader = {
  getChainId: async () => 44005,
  getBlockNumber: async () => 5000n,
  getBlockTimestamp: async (b) => blockTimes.get(b) ?? BigInt(Math.floor(Date.now() / 1000)),
  async getLogs({ args, fromBlock, toBlock }) {
    const want = args.to.map((a) => a.toLowerCase());
    return logs.filter((l) => l.blockNumber >= fromBlock && l.blockNumber <= toBlock && want.includes(l.args.to.toLowerCase()));
  },
  async getTransactionReceipt({ hash: hh }) {
    const r = receipts.get(hh);
    if (!r) throw new TransactionReceiptNotFoundError({ hash: hh });
    return {
      status: "success", blockNumber: 4000n, blockHash: BH, from: r.from as Hex, to: TUSD8_ADDRESS,
      logs: [{ address: TUSD8_ADDRESS, topics: [TRANSFER_TOPIC, pad(r.from as Hex), pad(r.to as Hex)], data: encodeAbiParameters([{ type: "uint256" }], [r.value]),
        logIndex: 0, blockNumber: 4000n, blockHash: BH, transactionHash: hh, transactionIndex: 0, removed: false } as Log],
    };
  },
  async getTransaction({ hash: hh }) { throw new TransactionNotFoundError({ hash: hh }); },
};

function chainTransfer(from: string, to: string, value: bigint, block = 4000n) {
  const t = hash();
  logs.push({ transactionHash: t, logIndex: 0, blockNumber: block, blockHash: BH, args: { from: from as Hex, to: to as Hex, value } });
  receipts.set(t, { from, to, value });
  return t;
}

let db: Db;
let supplierId = "";
beforeAll(async () => {
  db = await createTestDb();
  supplierId = (await createSupplier(db, operator, { name: "GlobalParts Ltd", country: "Germany", walletAddress: SUPPLIER })).id;
});
afterAll(async () => { await db.close(); });

async function approved(ref: string, amount = "1.00") {
  const inv = await createInvoice(db, operator, { supplierId, reference: ref, amount });
  await submitForApproval(db, operator, inv.id);
  await approveInvoice(db, approver, inv.id);
  return inv.id;
}

describe("chain scanner", () => {
  it("application sync failure: chain paid, app never recorded the hash -> recovered + exception", async () => {
    const id = await approved("INV-SYNC");
    const plan = await preparePayment(db, operator, id, { payer: PAYER });
    // Browser closed after signing: attachTxHash never ran.
    const t = chainTransfer(PAYER, SUPPLIER, 1_000_000n);
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 3000n });
    expect(r.syncRecovered).toBe(1);
    const [att] = await db.query<{ status: string; tx_hash: string }>(`select status, tx_hash from payment_attempts where id=$1`, [plan.attemptId]);
    expect(att).toEqual({ status: "sync_recovered", tx_hash: t });
    const inv = (await getInvoice(db, id))!;
    expect(inv.status).toBe("paid");
    expect(inv.settled_amount).toBe("1000000");
    const ex = await listExceptions(db, null, { invoiceId: id });
    expect(ex.map((e) => e.type)).toEqual(["application_sync_failure"]);
    const audit = await db.query<{ action: string }>(`select action from audit_logs where entity_id=$1 and action='payment.sync_recovered'`, [id]);
    expect(audit).toHaveLength(1);
  });

  it("unmatched transfer into a supplier wallet is kept for manual review", async () => {
    chainTransfer(STRANGER, SUPPLIER, 777_000n, 4100n);
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 4050n });
    expect(r.unmatched).toBe(1);
    const ex = (await listExceptions(db, null)).filter((e) => e.type === "unmatched_transfer");
    expect(ex).toHaveLength(1);
    expect(ex[0]!.invoice_id).toBeNull();
    expect(ex[0]!.supplier_id).toBe(supplierId);
  });

  it("re-scanning the same range is idempotent", async () => {
    const before = await db.query<{ n: number }>(`select (select count(*) from verified_transfers)::int + (select count(*) from exceptions)::int as n`);
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 3000n });
    expect(r.alreadyKnown).toBe(r.logs);
    expect(r.unmatched + r.syncRecovered).toBe(0);
    const after = await db.query<{ n: number }>(`select (select count(*) from verified_transfers)::int + (select count(*) from exceptions)::int as n`);
    expect(after).toEqual(before);
  });

  it("finalises a submitted attempt the poller never verified", async () => {
    const id = await approved("INV-LATE-VERIFY");
    const plan = await preparePayment(db, operator, id, { payer: PAYER });
    const t = chainTransfer(PAYER, SUPPLIER, 1_000_000n, 4200n);
    await attachTxHash(db, operator, plan.attemptId, t);
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 4150n });
    expect(r.attemptsFinalised).toBe(1);
    expect((await getInvoice(db, id))!.status).toBe("paid");
  });

  const attemptState = (id: string) => db.query<{ status: string; tx_hash: string | null }>(`select status, tx_hash from payment_attempts where id = $1`, [id]);

  it("does not recover into a cancelled attempt from long before the transfer (unrelated later payment)", async () => {
    const id = await approved("INV-OLD-CANCEL", "1.30");
    const plan = await preparePayment(db, operator, id, { payer: PAYER });
    await cancelAttempt(db, operator, plan.attemptId, "User rejected in wallet");
    await db.query(`update payment_attempts set created_at = now() - interval '3 days' where id = $1`, [plan.attemptId]);
    chainTransfer(PAYER, SUPPLIER, 1_300_000n, 4300n); // same payer, recipient and amount, but today
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 4290n });
    expect(r).toMatchObject({ syncRecovered: 0, unmatched: 1 });
    expect(await attemptState(plan.attemptId)).toEqual([{ status: "cancelled", tx_hash: null }]);
    expect((await getInvoice(db, id))!.settled_amount).toBe("0");
  });

  it("does not recover a transfer made before the attempt existed", async () => {
    const id = await approved("INV-BEFORE", "1.35");
    const plan = await preparePayment(db, operator, id, { payer: PAYER });
    blockTimes.set(4310n, BigInt(Math.floor(Date.now() / 1000) - 2 * 3600)); // two hours before the attempt
    chainTransfer(PAYER, SUPPLIER, 1_350_000n, 4310n);
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 4305n });
    expect(r).toMatchObject({ syncRecovered: 0, unmatched: 1 });
    expect(await attemptState(plan.attemptId)).toEqual([{ status: "initiated", tx_hash: null }]);
    expect((await getInvoice(db, id))!.settled_amount).toBe("0");
  });

  it("two equally good candidate attempts: does not guess, keeps the transfer unmatched", async () => {
    const a = await approved("INV-AMBIG-1", "1.40");
    const b = await approved("INV-AMBIG-2", "1.40");
    const pa = await preparePayment(db, operator, a, { payer: PAYER });
    const pb = await preparePayment(db, operator, b, { payer: PAYER });
    chainTransfer(PAYER, SUPPLIER, 1_400_000n, 4320n);
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 4315n });
    expect(r).toMatchObject({ syncRecovered: 0, unmatched: 1 });
    expect(await attemptState(pa.attemptId)).toEqual([{ status: "initiated", tx_hash: null }]);
    expect(await attemptState(pb.attemptId)).toEqual([{ status: "initiated", tx_hash: null }]);
    const [res] = await db.query<{ explanation: string }>(`select explanation from reconciliation_results where outcome = 'unmatched' order by created_at desc limit 1`);
    expect(res!.explanation).toMatch(/Matches 2 unsent payment attempts/);
  });

  it("a transfer from an unrelated payer is never attached to an attempt", async () => {
    const id = await approved("INV-UNRELATED", "1.45");
    const plan = await preparePayment(db, operator, id, { payer: PAYER });
    chainTransfer(STRANGER, SUPPLIER, 1_450_000n, 4330n); // same amount and recipient, different payer
    const r = await scanSupplierTransfers(db, reader, { fromBlock: 4325n });
    expect(r).toMatchObject({ syncRecovered: 0, unmatched: 1 });
    expect(await attemptState(plan.attemptId)).toEqual([{ status: "initiated", tx_hash: null }]);
  });

  it("stores a cursor so the next scan continues where it stopped", async () => {
    const r = await scanSupplierTransfers(db, reader);
    expect(BigInt(r.fromBlock)).toBe(4999n); // last scanned 4998 (head 5000, 3 confirmations)
  });
});

describe("exception workflow", () => {
  it("operator can investigate and add notes, but cannot resolve a blocking exception", async () => {
    const ex = (await listExceptions(db, null)).find((e) => e.type === "unmatched_transfer")!;
    await changeExceptionStatus(db, operator, ex.id, "investigating", "Emailed payer to ask what it was for");
    await addExceptionNote(db, operator, ex.id, "Payer says it was a deposit for next order");
    await expect(changeExceptionStatus(db, operator, ex.id, "resolved", "Deposit for PO-900, keep as credit")).rejects.toThrow(/Only an approver/);
  });

  it("resolution needs a real note; approver resolves; invalid transitions rejected", async () => {
    const ex = (await listExceptions(db, null)).find((e) => e.type === "unmatched_transfer")!;
    await expect(changeExceptionStatus(db, approver, ex.id, "resolved", "ok")).rejects.toThrow(/resolution note/);
    await changeExceptionStatus(db, approver, ex.id, "resolved", "Deposit for PO-900, recorded as supplier credit");
    await changeExceptionStatus(db, approver, ex.id, "closed", "Credit recorded in ERP, closing");
    await expect(changeExceptionStatus(db, approver, ex.id, "open", "reopen")).rejects.toThrow(/Can't move/);
    const notes = await db.query<{ n: number }>(`select count(*)::int as n from exception_notes where exception_id=$1`, [ex.id]);
    expect(notes[0]!.n).toBe(4);
  });

  it("resolving an overpayment exception lets the invoice become paid (no funds moved)", async () => {
    const id = await approved("INV-OVER-RESOLVE", "1.00");
    const plan = await preparePayment(db, operator, id, { payer: PAYER, amount: "1.50" });
    const t = chainTransfer(PAYER, SUPPLIER, 1_500_000n, 4300n);
    await attachTxHash(db, operator, plan.attemptId, t);
    await processAttempt(db, reader, plan.attemptId);
    expect((await getInvoice(db, id))!.status).toBe("exception");
    const ex = (await listExceptions(db, null, { invoiceId: id }))[0]!;
    expect(ex.type).toBe("overpayment");
    await changeExceptionStatus(db, approver, ex.id, "resolved", "Supplier confirmed 0.50 held as credit against next invoice");
    const inv = (await getInvoice(db, id))!;
    expect(inv.status).toBe("paid");
    expect(inv.settled_amount).toBe("1000000"); // evidence and applied amounts unchanged
  });
});
