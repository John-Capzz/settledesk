/** SIMULATED: deterministic fake chain reader. No network. */
import { describe, expect, it } from "vitest";
import { encodeAbiParameters, pad, TransactionNotFoundError, TransactionReceiptNotFoundError, type Hex, type Log } from "viem";
import { extractTokenTransfers, verifyTransaction, type ChainReader } from "@/lib/chain/verify";
import { TRANSFER_TOPIC, TUSD8_ADDRESS } from "@/lib/chain/aevum";

const HASH = ("0x" + "ab".repeat(32)) as Hex;
const PAYER = "0x1111111111111111111111111111111111111111";
const SUPPLIER = "0x2222222222222222222222222222222222222222";
const FAKE_TOKEN = "0x3333333333333333333333333333333333333333";

function transferLog(token: string, from: string, to: string, value: bigint, logIndex = 0): Log {
  return {
    address: token as Hex,
    topics: [TRANSFER_TOPIC, pad(from as Hex), pad(to as Hex)],
    data: encodeAbiParameters([{ type: "uint256" }], [value]),
    logIndex, blockNumber: 100n, blockHash: ("0x" + "cd".repeat(32)) as Hex, transactionHash: HASH,
    transactionIndex: 0, removed: false,
  } as Log;
}

function reader(over: Partial<ChainReader> & { status?: "success" | "reverted"; logs?: Log[]; head?: bigint } = {}): ChainReader {
  return {
    getChainId: async () => 44005,
    getBlockNumber: async () => over.head ?? 110n,
    getTransactionReceipt: async () => ({
      status: over.status ?? "success", blockNumber: 100n, blockHash: ("0x" + "cd".repeat(32)) as Hex,
      from: PAYER as Hex, to: TUSD8_ADDRESS, logs: over.logs ?? [transferLog(TUSD8_ADDRESS, PAYER, SUPPLIER, 2_500_000_000n)],
    }),
    getTransaction: async () => ({ hash: HASH }),
    ...over,
  };
}

describe("extractTokenTransfers", () => {
  it("parses tUSD8 Transfer events", () => {
    const t = extractTokenTransfers([transferLog(TUSD8_ADDRESS, PAYER, SUPPLIER, 5n, 3)]);
    expect(t).toEqual([{ logIndex: 3, token: TUSD8_ADDRESS, from: PAYER, to: SUPPLIER, value: "5" }]);
  });
  it("ignores Transfer events from a different token contract (wrong token)", () => {
    expect(extractTokenTransfers([transferLog(FAKE_TOKEN, PAYER, SUPPLIER, 5n)])).toEqual([]);
  });
});

describe("verifyTransaction", () => {
  it("confirmed: success receipt with enough confirmations", async () => {
    const ev = await verifyTransaction(reader(), HASH);
    expect(ev.status).toBe("confirmed");
    expect(ev.transfers).toHaveLength(1);
    expect(ev.transfers[0]!.value).toBe("2500000000");
  });
  it("confirming: success receipt below the confirmation threshold", async () => {
    const ev = await verifyTransaction(reader({ head: 100n }), HASH, { minConfirmations: 3n });
    expect(ev.status).toBe("confirming");
  });
  it("reverted: never reports transfers, even if logs are present", async () => {
    const ev = await verifyTransaction(reader({ status: "reverted" }), HASH);
    expect(ev.status).toBe("reverted");
    expect(ev.transfers).toEqual([]);
  });
  it("pending: tx known, no receipt", async () => {
    const ev = await verifyTransaction(reader({
      getTransactionReceipt: async () => { throw new TransactionReceiptNotFoundError({ hash: HASH }); },
    }), HASH);
    expect(ev.status).toBe("pending");
  });
  it("not_found: node does not know the hash", async () => {
    const ev = await verifyTransaction(reader({
      getTransactionReceipt: async () => { throw new TransactionReceiptNotFoundError({ hash: HASH }); },
      getTransaction: async () => { throw new TransactionNotFoundError({ hash: HASH }); },
    }), HASH);
    expect(ev.status).toBe("not_found");
  });
  it("rpc_error: timeout is unknown, not failed", async () => {
    const ev = await verifyTransaction(reader({ getChainId: async () => { throw new Error("timeout"); } }), HASH);
    expect(ev.status).toBe("rpc_error");
    expect(ev.transfers).toEqual([]);
  });
  it("wrong_chain: RPC on another network", async () => {
    const ev = await verifyTransaction(reader({ getChainId: async () => 1 }), HASH);
    expect(ev.status).toBe("wrong_chain");
  });
  it("rejects malformed hashes", async () => {
    expect((await verifyTransaction(reader(), "0x123")).status).toBe("not_found");
  });
});

describe("verifyTransaction: stalled RPC", () => {
  it("reports rpc_error (unknown), never not_found or failed, when the pending lookup stalls", async () => {
    const stalled: ChainReader = {
      getChainId: async () => 44005,
      getBlockNumber: async () => 1n,
      async getTransactionReceipt({ hash }) { throw new TransactionReceiptNotFoundError({ hash }); },
      getTransaction: () => new Promise(() => {}), // the node never answers
    };
    const t0 = Date.now();
    const ev = await verifyTransaction(stalled, "0x" + "ab".repeat(32), { pendingLookupTimeoutMs: 50 });
    expect(ev.status).toBe("rpc_error");
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
