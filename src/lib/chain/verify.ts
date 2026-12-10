/**
 * Independent settlement verification.
 *
 * Given only a transaction hash, read the chain (never the wallet's word) and report:
 *  - whether the transaction exists, is pending, reverted or confirmed (with enough confirmations),
 *  - every tUSD8 Transfer event the receipt actually emitted.
 *
 * Rules this module enforces:
 *  - A tx hash alone proves nothing. Only a receipt with status "success" counts.
 *  - A reverted receipt never yields transfers (EVM rolls back logs on revert; we also drop them defensively).
 *  - A timeout or RPC failure is "rpc_error" (unknown), never "failed".
 *  - Only logs emitted by the configured token contract count. A look-alike token is ignored.
 */
import {
  decodeEventLog,
  getAddress,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Address,
  type Hex,
  type Log,
} from "viem";
import { AEVUM_CHAIN_ID, erc20Abi, MIN_CONFIRMATIONS, TRANSFER_TOPIC, TUSD8_ADDRESS } from "./aevum";

export type VerificationStatus =
  | "confirmed" // receipt success + >= MIN_CONFIRMATIONS
  | "confirming" // receipt success, not enough confirmations yet
  | "reverted" // receipt status = reverted
  | "pending" // tx known to the node, no receipt yet
  | "not_found" // node does not know this hash
  | "wrong_chain" // RPC answered with a different chain id
  | "rpc_error"; // could not determine (timeout / network). Unknown, NOT failed.

export interface VerifiedTokenTransfer {
  logIndex: number;
  token: Address;
  from: Address;
  to: Address;
  /** Base units as decimal string (bigint-safe for JSON). */
  value: string;
}

export interface TxEvidence {
  chainId: number;
  txHash: Hex;
  status: VerificationStatus;
  blockNumber?: string;
  blockHash?: Hex;
  txFrom?: Address;
  txTo?: Address | null;
  confirmations?: string;
  /** tUSD8 Transfer events from the receipt. Always [] unless status is confirmed/confirming. */
  transfers: VerifiedTokenTransfer[];
  checkedAt: string;
  error?: string;
}

/** Minimal surface of viem's PublicClient used here, so tests can inject fakes. */
export interface ChainReader {
  getChainId(): Promise<number>;
  getBlockNumber(): Promise<bigint>;
  getTransactionReceipt(args: { hash: Hex }): Promise<{
    status: "success" | "reverted";
    blockNumber: bigint;
    blockHash: Hex;
    from: Address;
    to: Address | null;
    logs: Log[];
  }>;
  getTransaction(args: { hash: Hex }): Promise<{ hash: Hex }>;
}

export const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

/** Pure: pull Transfer events of `token` out of receipt logs. Ignores other contracts and malformed logs. */
export function extractTokenTransfers(logs: readonly Log[], token: Address = TUSD8_ADDRESS): VerifiedTokenTransfer[] {
  const want = token.toLowerCase();
  const out: VerifiedTokenTransfer[] = [];
  for (const log of logs) {
    if (log.address.toLowerCase() !== want) continue;
    if (log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC) continue;
    if ((log as { removed?: boolean }).removed) continue;
    try {
      const ev = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics, eventName: "Transfer" });
      out.push({
        logIndex: Number(log.logIndex ?? 0),
        token: getAddress(log.address),
        from: getAddress(ev.args.from),
        to: getAddress(ev.args.to),
        value: ev.args.value.toString(),
      });
    } catch {
      // Malformed Transfer-shaped log (e.g. ERC-721 style indexed value). Not a valid tUSD8 transfer.
    }
  }
  return out;
}

/** Upper bound for the "is it pending?" lookup after a receipt is not found. */
export const PENDING_LOOKUP_TIMEOUT_MS = 12_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p.finally(() => clearTimeout(t)),
    new Promise<never>((_, reject) => { t = setTimeout(() => reject(new Error(`No answer from the RPC within ${ms / 1000} s`)), ms); }),
  ]);
}

export async function verifyTransaction(
  client: ChainReader,
  txHash: string,
  opts: { token?: Address; expectedChainId?: number; minConfirmations?: bigint; pendingLookupTimeoutMs?: number } = {},
): Promise<TxEvidence> {
  const token = opts.token ?? TUSD8_ADDRESS;
  const expectedChainId = opts.expectedChainId ?? AEVUM_CHAIN_ID;
  const minConf = opts.minConfirmations ?? MIN_CONFIRMATIONS;
  const base = { chainId: expectedChainId, txHash: txHash as Hex, transfers: [], checkedAt: new Date().toISOString() };

  if (!TX_HASH_RE.test(txHash)) return { ...base, status: "not_found", error: "Not a valid transaction hash" };

  try {
    const chainId = await client.getChainId();
    if (chainId !== expectedChainId) {
      return { ...base, chainId, status: "wrong_chain", error: `RPC reports chain ${chainId}, expected ${expectedChainId}` };
    }

    let receipt: Awaited<ReturnType<ChainReader["getTransactionReceipt"]>>;
    try {
      receipt = await client.getTransactionReceipt({ hash: txHash as Hex });
    } catch (e) {
      if (!(e instanceof TransactionReceiptNotFoundError)) throw e;
      try {
        // Observed 2026-12-10: the Aevum RPC can stall on eth_getTransactionByHash for a hash it doesn't know, and
        // viem's retries then take ~90 s. Cap this lookup so a check returns well inside a serverless request; a
        // timeout is reported as rpc_error (status unknown), never as failed or not found.
        await withTimeout(client.getTransaction({ hash: txHash as Hex }), opts.pendingLookupTimeoutMs ?? PENDING_LOOKUP_TIMEOUT_MS);
        return { ...base, status: "pending" };
      } catch (e2) {
        if (e2 instanceof TransactionNotFoundError) return { ...base, status: "not_found" };
        throw e2;
      }
    }

    const head = await client.getBlockNumber();
    const confirmations = head >= receipt.blockNumber ? head - receipt.blockNumber + 1n : 0n;
    const common = {
      ...base,
      blockNumber: receipt.blockNumber.toString(),
      blockHash: receipt.blockHash,
      txFrom: getAddress(receipt.from),
      txTo: receipt.to ? getAddress(receipt.to) : null,
      confirmations: confirmations.toString(),
    };

    if (receipt.status !== "success") return { ...common, status: "reverted", transfers: [] };

    return {
      ...common,
      status: confirmations >= minConf ? "confirmed" : "confirming",
      transfers: extractTokenTransfers(receipt.logs, token),
    };
  } catch (e) {
    return { ...base, status: "rpc_error", error: e instanceof Error ? e.message.split("\n")[0] : String(e) };
  }
}
