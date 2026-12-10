/**
 * LOCAL + SIMULATED: payer attribution. A transfer counts toward a payment attempt only if the ERC-20 Transfer EVENT's
 * `from` is the payer recorded on the attempt and its `to` is the approved recipient snapshot. The top-level tx sender
 * is never used as a substitute. In-memory Postgres, deterministic fake Aevum reader.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeAbiParameters, pad, TransactionNotFoundError, TransactionReceiptNotFoundError, type Hex, type Log } from "viem";
import { createTestDb, type Db } from "@/lib/database/driver";
import { DEMO_ACTORS } from "@/lib/actor";
import { TRANSFER_TOPIC, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import type { ChainReader } from "@/lib/chain/verify";
import { createSupplier } from "@/features/suppliers/service";
import { approveInvoice, createInvoice, getInvoice, submitForApproval } from "@/features/invoices/service";
import { attachTxHash, preparePayment, processAttempt } from "@/features/payments/service";

const [operator, approver] = DEMO_ACTORS as [typeof DEMO_ACTORS[0], typeof DEMO_ACTORS[0]];
const PAYER = "0x2E802a6216eE91624868F0C660156662ab223a14";      // wallet A, recorded on the attempt
const OTHER_PAYER = "0x7777777777777777777777777777777777777777"; // wallet B
const SUPPLIER = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";   // approved recipient
const ELSEWHERE = "0x9999999999999999999999999999999999999999";
const RELAYER = "0x5555555555555555555555555555555555555555";
const FAKE_TOKEN = "0x1111111111111111111111111111111111111111";
const BH = ("0x" + "cd".repeat(32)) as Hex;

interface FakeLog { from: string; to: string; value: bigint; token?: string }
interface FakeTx { status: "success" | "reverted"; logs: FakeLog[]; txFrom?: string }
const chain = new Map<string, FakeTx>();
let n = 0;
const newHash = () => ("0x" + (0xa000 + ++n).toString(16).padStart(64, "0")) as Hex;

const reader: ChainReader = {
  getChainId: async () => 44005,
  getBlockNumber: async () => 1000n,
  async getTransactionReceipt({ hash }) {
    const f = chain.get(hash);
    if (!f) throw new TransactionReceiptNotFoundError({ hash });
    const logs = f.logs.map((l, i) => ({
      address: l.token ?? TUSD8_ADDRESS, topics: [TRANSFER_TOPIC, pad(l.from as Hex), pad(l.to as Hex)],
      data: encodeAbiParameters([{ type: "uint256" }], [l.value]), logIndex: i, blockNumber: 990n,
      blockHash: BH, transactionHash: hash, transactionIndex: 0, removed: false,
    } as Log));
    // A reverted receipt carries no logs (the EVM rolls them back); verify.ts also drops them defensively.
    return { status: f.status, blockNumber: 990n, blockHash: BH, from: (f.txFrom ?? PAYER) as Hex, to: TUSD8_ADDRESS, logs: f.status === "success" ? logs : [] };
  },
  async getTransaction({ hash }) { throw new TransactionNotFoundError({ hash }); },
};

let db: Db;
let supplierId = "";
beforeAll(async () => {
  db = await createTestDb();
  supplierId = (await createSupplier(db, operator, { name: "Attribution Parts", country: "Kenya", walletAddress: SUPPLIER })).id;
});
afterAll(async () => { await db.close(); });

async function approvedInvoice(ref: string, amount = "2.00") {
  const inv = await createInvoice(db, operator, { supplierId, reference: ref, amount });
  await submitForApproval(db, operator, inv.id);
  await approveInvoice(db, approver, inv.id);
  return inv.id;
}

async function payWith(invoiceId: string, tx: (amount: bigint) => FakeTx) {
  const plan = await preparePayment(db, operator, invoiceId, { payer: PAYER });
  const hash = newHash();
  chain.set(hash, tx(BigInt(plan.amount)));
  await attachTxHash(db, operator, plan.attemptId, hash);
  return { plan, hash, result: await processAttempt(db, reader, plan.attemptId) };
}

const state = async (id: string) => {
  const inv = (await getInvoice(db, id))!;
  const exc = await db.query<{ type: string; title: string }>(`select type, title from exceptions where invoice_id = $1 order by created_at`, [id]);
  const rec = await db.query<{ outcome: string; applied_amount: string }>(
    `select outcome, applied_amount::text from reconciliation_results where invoice_id = $1 order by created_at`, [id]);
  return { status: inv.status, settled: inv.settled_amount, exc, rec };
};

describe("payer attribution", () => {
  it("A. correct payer, recipient and amount: exact reconciliation", async () => {
    const id = await approvedInvoice("ATTR-A");
    const { result } = await payWith(id, (v) => ({ status: "success", logs: [{ from: PAYER, to: SUPPLIER, value: v }] }));
    expect(result.outcomes).toEqual(["exact"]);
    expect(await state(id)).toMatchObject({ status: "paid", settled: "2000000" });
  });

  it("B. a different payer's transfer to the approved recipient is not applied; evidence kept and an exception opened", async () => {
    const id = await approvedInvoice("ATTR-B");
    const { result, hash } = await payWith(id, (v) => ({ status: "success", logs: [{ from: OTHER_PAYER, to: SUPPLIER, value: v }] }));
    expect(result.outcomes).toEqual(["unmatched"]);
    const s = await state(id);
    expect(s.settled).toBe("0");
    expect(s.status).not.toBe("paid");
    expect(s.rec).toEqual([{ outcome: "unmatched", applied_amount: "0" }]);
    expect(s.exc.map((e) => e.type)).toEqual(["unmatched_transfer"]);
    expect(s.exc[0]!.title).toMatch(/different payer/i);
    // The transfer evidence is preserved.
    const [vt] = await db.query<{ from_address: string }>(`select from_address from verified_transfers where tx_hash = $1`, [hash]);
    expect(vt!.from_address.toLowerCase()).toBe(OTHER_PAYER.toLowerCase());
  });

  it("C. correct payer to a wrong recipient: wrong-recipient exception, invoice not paid", async () => {
    const id = await approvedInvoice("ATTR-C");
    const { result } = await payWith(id, (v) => ({ status: "success", logs: [{ from: PAYER, to: ELSEWHERE, value: v }] }));
    expect(result.outcomes).toEqual(["wrong_recipient"]);
    const s = await state(id);
    expect(s.settled).toBe("0");
    expect(s.status).toBe("exception");
    expect(s.exc.map((e) => e.type)).toEqual(["wrong_recipient"]);
  });

  it("D. several Transfer logs in one transaction are evaluated independently; only the eligible one counts", async () => {
    const id = await approvedInvoice("ATTR-D");
    const { result } = await payWith(id, (v) => ({ status: "success", logs: [
      { from: PAYER, to: SUPPLIER, value: v },            // eligible
      { from: OTHER_PAYER, to: SUPPLIER, value: v },      // different payer
      { from: PAYER, to: ELSEWHERE, value: 500_000n },    // payer to another wallet
    ] }));
    expect([...result.outcomes].sort()).toEqual(["exact", "unmatched", "wrong_recipient"]);
    const s = await state(id);
    expect(s.settled).toBe("2000000"); // only the eligible transfer was applied, once
    expect(s.rec.reduce((a, r) => a + BigInt(r.applied_amount), 0n)).toBe(2_000_000n);
    expect(s.exc.map((e) => e.type).sort()).toEqual(["unmatched_transfer", "wrong_recipient"]);
  });

  it("E. a different top-level sender does not block a transfer whose Transfer event comes from the payer", async () => {
    const id = await approvedInvoice("ATTR-E");
    const { result } = await payWith(id, (v) => ({ status: "success", txFrom: RELAYER, logs: [{ from: PAYER, to: SUPPLIER, value: v }] }));
    expect(result.outcomes).toEqual(["exact"]);
    expect(await state(id)).toMatchObject({ status: "paid", settled: "2000000" });
  });

  it("E2. the top-level sender being the payer does not make another wallet's Transfer event count", async () => {
    const id = await approvedInvoice("ATTR-E2");
    const { result } = await payWith(id, (v) => ({ status: "success", txFrom: PAYER, logs: [{ from: OTHER_PAYER, to: SUPPLIER, value: v }] }));
    expect(result.outcomes).toEqual(["unmatched"]);
    expect((await state(id)).settled).toBe("0");
  });

  it("F. repeated processing is idempotent: no double settlement, no duplicate results or exceptions", async () => {
    const id = await approvedInvoice("ATTR-F");
    const { plan } = await payWith(id, (v) => ({ status: "success", logs: [
      { from: PAYER, to: SUPPLIER, value: v }, { from: OTHER_PAYER, to: SUPPLIER, value: 1n },
    ] }));
    const before = await state(id);
    // Force re-verification of a final attempt, then process again several times.
    await db.query(`update payment_attempts set status = 'submitted' where id = $1`, [plan.attemptId]);
    for (let i = 0; i < 3; i++) await processAttempt(db, reader, plan.attemptId);
    const after = await state(id);
    expect(after.settled).toBe(before.settled);
    expect(after.rec).toEqual(before.rec);
    expect(after.exc).toEqual(before.exc);
  });

  it("G. a look-alike token is ignored: nothing applied", async () => {
    const id = await approvedInvoice("ATTR-G");
    const { result } = await payWith(id, (v) => ({ status: "success", logs: [{ from: PAYER, to: SUPPLIER, value: v, token: FAKE_TOKEN }] }));
    expect(result.outcomes).toEqual(["wrong_token"]);
    const s = await state(id);
    expect(s.settled).toBe("0");
    expect(s.status).not.toBe("paid");
  });

  it("H. a reverted transaction credits nothing", async () => {
    const id = await approvedInvoice("ATTR-H");
    const { result } = await payWith(id, (v) => ({ status: "reverted", logs: [{ from: PAYER, to: SUPPLIER, value: v }] }));
    expect(result).toMatchObject({ status: "reverted", outcomes: ["reverted"] });
    const s = await state(id);
    expect(s.settled).toBe("0");
    expect(s.exc.map((e) => e.type)).toEqual(["failed_transaction"]);
  });
});
