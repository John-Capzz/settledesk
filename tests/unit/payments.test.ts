/**
 * LOCAL + SIMULATED: payment lifecycle on in-memory Postgres with a deterministic fake Aevum reader.
 * Covers exact, partial, overpayment, duplicate, wrong recipient, reverted, missing confirmation,
 * RPC failure (unknown), idempotent reprocessing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeAbiParameters, pad, TransactionNotFoundError, TransactionReceiptNotFoundError, type Hex, type Log } from "viem";
import { createTestDb, type Db } from "@/lib/database/driver";
import { DEMO_ACTORS } from "@/lib/actor";
import { TRANSFER_TOPIC, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import type { ChainReader } from "@/lib/chain/verify";
import { createSupplier } from "@/features/suppliers/service";
import { approveInvoice, createInvoice, getInvoice, submitForApproval } from "@/features/invoices/service";
import { attachTxHash, cancelAttempt, NOT_FOUND_GRACE_MS, preparePayment, processAttempt } from "@/features/payments/service";

const [operator, approver] = DEMO_ACTORS as [typeof DEMO_ACTORS[0], typeof DEMO_ACTORS[0]];
const PAYER = "0x2E802a6216eE91624868F0C660156662ab223a14";
const SUPPLIER = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";
const STRANGER = "0x9999999999999999999999999999999999999999";

type Fake = { status: "success" | "reverted" | "pending" | "missing" | "rpc_down"; to?: string; value?: bigint; from?: string };
const chain = new Map<string, Fake>();
let n = 0;
const newHash = () => ("0x" + (++n).toString(16).padStart(64, "0")) as Hex;

const reader: ChainReader = {
  getChainId: async () => 44005,
  getBlockNumber: async () => 1000n,
  async getTransactionReceipt({ hash }) {
    const f = chain.get(hash);
    if (f?.status === "rpc_down") throw new Error("fetch failed: timeout");
    if (!f || f.status === "pending" || f.status === "missing") throw new TransactionReceiptNotFoundError({ hash });
    const logs: Log[] = f.status === "success" ? [{
      address: TUSD8_ADDRESS, topics: [TRANSFER_TOPIC, pad((f.from ?? PAYER) as Hex), pad((f.to ?? SUPPLIER) as Hex)],
      data: encodeAbiParameters([{ type: "uint256" }], [f.value ?? 0n]), logIndex: 0, blockNumber: 990n,
      blockHash: ("0x" + "cd".repeat(32)) as Hex, transactionHash: hash, transactionIndex: 0, removed: false,
    } as Log] : [];
    return { status: f.status === "success" ? "success" : "reverted", blockNumber: 990n, blockHash: ("0x" + "cd".repeat(32)) as Hex, from: PAYER, to: TUSD8_ADDRESS, logs };
  },
  async getTransaction({ hash }) {
    if (chain.get(hash)?.status === "pending") return { hash };
    throw new TransactionNotFoundError({ hash });
  },
};

let db: Db;
let supplierId = "";
beforeAll(async () => {
  db = await createTestDb();
  supplierId = (await createSupplier(db, operator, { name: "GlobalParts Ltd", country: "Germany", walletAddress: SUPPLIER })).id;
});
afterAll(async () => { await db.close(); });

async function approvedInvoice(ref: string, amount = "2.50") {
  const inv = await createInvoice(db, operator, { supplierId, reference: ref, amount });
  await submitForApproval(db, operator, inv.id);
  await approveInvoice(db, approver, inv.id);
  return inv.id;
}

/** prepare -> sign (fake) -> attach -> process */
async function pay(invoiceId: string, onChain: Omit<Fake, "status"> & { status?: Fake["status"] }, amount?: string) {
  const plan = await preparePayment(db, operator, invoiceId, { payer: PAYER, amount });
  const hash = newHash();
  chain.set(hash, { status: "success", value: BigInt(plan.amount), to: plan.recipient, ...onChain });
  await attachTxHash(db, operator, plan.attemptId, hash);
  return { plan, hash, result: await processAttempt(db, reader, plan.attemptId) };
}

const exceptionsFor = (invoiceId: string) =>
  db.query<{ type: string; status: string }>(`select type, status from exceptions where invoice_id=$1 order by created_at`, [invoiceId]);

describe("payment lifecycle", () => {
  it("exact payment: verified, reconciled, invoice paid, audited", async () => {
    const id = await approvedInvoice("INV-EXACT");
    const { result } = await pay(id, {});
    expect(result).toMatchObject({ status: "confirmed", outcomes: ["exact"] });
    const inv = (await getInvoice(db, id))!;
    expect(inv.status).toBe("paid");
    expect(inv.settled_amount).toBe("2500000");
    expect(await exceptionsFor(id)).toEqual([]);
    const actions = (await db.query<{ action: string }>(`select action from audit_logs where entity_id=$1 order by id`, [id])).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["payment.initiated", "payment.submitted", "payment.verified", "reconciliation.result", "invoice.status_changed"]));
  });

  it("refuses to pay an already settled invoice", async () => {
    const id = await approvedInvoice("INV-PAID-TWICE");
    await pay(id, {});
    await expect(preparePayment(db, operator, id, { payer: PAYER })).rejects.toThrow(/already settled/);
  });

  it("idempotent: re-processing the same attempt changes nothing", async () => {
    const id = await approvedInvoice("INV-IDEMP");
    const { plan } = await pay(id, {});
    const again = await processAttempt(db, reader, plan.attemptId);
    expect(again.alreadyFinal).toBe(true);
    const [c] = await db.query<{ n: number }>(`select count(*)::int as n from reconciliation_results where invoice_id=$1`, [id]);
    expect(c!.n).toBe(1);
    expect((await getInvoice(db, id))!.settled_amount).toBe("2500000");
  });

  it("partial payment: invoice stays partially paid; second instalment settles it", async () => {
    const id = await approvedInvoice("INV-PARTIAL");
    const first = await pay(id, {}, "1.00");
    expect(first.result.outcomes).toEqual(["partial"]);
    let inv = (await getInvoice(db, id))!;
    expect(inv.status).toBe("partially_paid");
    expect(inv.settled_amount).toBe("1000000");
    expect(await exceptionsFor(id)).toEqual([{ type: "partial_payment", status: "open" }]);
    const second = await pay(id, {});
    expect(second.plan.amount).toBe("1500000");
    expect(second.result.outcomes).toEqual(["exact"]);
    inv = (await getInvoice(db, id))!;
    expect(inv.status).toBe("paid");
    expect(inv.settled_amount).toBe("2500000");
  });

  it("overpayment: applies only the amount owed and blocks 'paid' behind an exception", async () => {
    const id = await approvedInvoice("INV-OVER");
    const { result } = await pay(id, {}, "3.00");
    expect(result.outcomes).toEqual(["overpayment"]);
    const inv = (await getInvoice(db, id))!;
    expect(inv.settled_amount).toBe("2500000");
    expect(inv.status).toBe("exception");
    const [r] = await db.query<{ excess_amount: string }>(`select excess_amount::text from reconciliation_results where invoice_id=$1`, [id]);
    expect(r!.excess_amount).toBe("500000");
  });

  it("wrong recipient on-chain: nothing applied, critical exception", async () => {
    const id = await approvedInvoice("INV-WRONG-TO");
    const { result } = await pay(id, { to: STRANGER });
    expect(result.outcomes).toEqual(["wrong_recipient"]);
    const inv = (await getInvoice(db, id))!;
    expect(inv.settled_amount).toBe("0");
    expect(inv.status).toBe("exception");
    expect((await exceptionsFor(id))[0]).toMatchObject({ type: "wrong_recipient" });
  });

  it("reverted: recorded as failed attempt, invoice remains payable", async () => {
    const id = await approvedInvoice("INV-REVERT");
    const { result } = await pay(id, { status: "reverted" });
    expect(result).toMatchObject({ status: "reverted", outcomes: ["reverted"] });
    const inv = (await getInvoice(db, id))!;
    expect(inv.status).toBe("approved");
    expect(inv.settled_amount).toBe("0");
    expect((await exceptionsFor(id))[0]).toMatchObject({ type: "failed_transaction" });
    // reprocessing a reverted attempt is a no-op
    expect((await processAttempt(db, reader, result.evidence ? (await db.query<{ id: string }>(`select id from payment_attempts where invoice_id=$1`, [id]))[0]!.id : "")).alreadyFinal).toBe(true);
  });

  it("RPC failure is unknown, not failed: state unchanged", async () => {
    const id = await approvedInvoice("INV-RPC");
    const { plan, result } = await pay(id, { status: "rpc_down" });
    expect(result.status).toBe("submitted");
    expect(result.explanation).toMatch(/unknown, not failed/);
    expect((await getInvoice(db, id))!.status).toBe("awaiting_payment");
    // RPC recovers: tx was actually fine
    const [{ tx_hash }] = (await db.query<{ tx_hash: string }>(`select tx_hash from payment_attempts where id=$1`, [plan.attemptId])) as [{ tx_hash: string }];
    chain.set(tx_hash, { status: "success", value: 2_500_000n });
    expect((await processAttempt(db, reader, plan.attemptId)).outcomes).toEqual(["exact"]);
  });

  it("missing then late confirmation after a re-payment = duplicate, never double-counted", async () => {
    const id = await approvedInvoice("INV-DUP");
    const { plan: p1, hash: h1 } = await pay(id, { status: "missing" });
    // Still within grace period: waiting
    expect((await getInvoice(db, id))!.status).toBe("awaiting_payment");
    // After grace period: flagged missing, invoice payable again
    const late = Date.now() + NOT_FOUND_GRACE_MS + 1000;
    expect((await processAttempt(db, reader, p1.attemptId, late)).status).toBe("not_found");
    expect((await getInvoice(db, id))!.status).toBe("approved");
    expect(await exceptionsFor(id)).toEqual([{ type: "missing_confirmation", status: "open" }]);
    // User pays again; it confirms
    expect((await pay(id, {})).result.outcomes).toEqual(["exact"]);
    expect((await getInvoice(db, id))!.status).toBe("paid");
    // The first tx lands after all
    chain.set(h1, { status: "success", value: 2_500_000n });
    const r = await processAttempt(db, reader, p1.attemptId, late);
    expect(r.outcomes).toEqual(["duplicate"]);
    const inv = (await getInvoice(db, id))!;
    expect(inv.settled_amount).toBe("2500000");
    expect(inv.status).toBe("exception");
    const ex = await exceptionsFor(id);
    expect(ex).toEqual([{ type: "missing_confirmation", status: "resolved" }, { type: "duplicate_payment", status: "open" }]);
  });

  it("one in-flight attempt per invoice; cancel frees it", async () => {
    const id = await approvedInvoice("INV-INFLIGHT");
    const p = await preparePayment(db, operator, id, { payer: PAYER });
    await expect(preparePayment(db, operator, id, { payer: PAYER })).rejects.toThrow(/already in progress/);
    await cancelAttempt(db, operator, p.attemptId, "User rejected the request in wallet");
    expect((await getInvoice(db, id))!.status).toBe("approved");
    await expect(preparePayment(db, operator, id, { payer: PAYER })).resolves.toBeTruthy();
  });

  it("a transaction hash cannot be linked to two payments", async () => {
    const a = await approvedInvoice("INV-HASH-A");
    const b = await approvedInvoice("INV-HASH-B");
    const pa = await preparePayment(db, operator, a, { payer: PAYER });
    const pb = await preparePayment(db, operator, b, { payer: PAYER });
    const h = newHash();
    await attachTxHash(db, operator, pa.attemptId, h);
    await expect(attachTxHash(db, operator, pb.attemptId, h)).rejects.toThrow(/already linked/);
  });
});
