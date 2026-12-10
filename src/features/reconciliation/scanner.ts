/**
 * Chain scanner: reads tUSD8 Transfer events INTO registered supplier wallets (active or revoked),
 * in ≤1,000-block chunks over HTTP (Aevum: no WebSocket, documented getLogs limit).
 *
 * For each transfer not already in verified_transfers:
 *  1. tx hash belongs to a payment attempt      -> finish that attempt through the normal verification path
 *  2. matches an attempt that never got a hash   -> APPLICATION SYNC FAILURE: chain says paid, app didn't record it.
 *     (same payer, recipient, amount; attempt initiated/cancelled, no hash)  Recover state from chain evidence,
 *     reconcile, and open an exception so the gap stays visible.
 *  3. anything else                              -> UNMATCHED TRANSFER, kept for manual review.
 * Only blocks with MIN_CONFIRMATIONS are scanned. Idempotent: re-scanning a range creates nothing new.
 */
import { getAbiItem, getAddress, type Address, type Hex, type PublicClient } from "viem";
import { DEMO_WORKSPACE_ID, SYSTEM_ACTOR, type Actor } from "@/lib/actor";
import type { Db } from "@/lib/database/driver";
import { AEVUM_CHAIN_ID, erc20Abi, MAX_LOG_RANGE, MIN_CONFIRMATIONS, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import type { ChainReader, TxEvidence } from "@/lib/chain/verify";
import { formatToken } from "@/lib/money";
import { recordAudit } from "@/features/audit/service";
import { openException } from "@/features/exceptions/service";
import { processAttempt } from "@/features/payments/service";
import { ingestTransfer, recomputeInvoiceStatus, reconcileOne } from "./service";

const TRANSFER = getAbiItem({ abi: erc20Abi, name: "Transfer" });
const CURSOR = "tusd8_into_supplier_wallets";
/** First scan looks back at most this many blocks (~1 day at ~1.9 s/block). */
const MAX_LOOKBACK = 45_000n;

export interface TransferLog {
  transactionHash: Hex;
  logIndex: number;
  blockNumber: bigint;
  blockHash: Hex;
  args: { from: Address; to: Address; value: bigint };
}

/**
 * Sync recovery matches a transfer to an attempt only if the transfer's block was produced after the attempt was
 * created (minus a small clock-skew allowance) and within this window. A long-cancelled attempt must not absorb an
 * unrelated later payment that happens to have the same payer, recipient and amount.
 */
export const RECOVERY_SKEW_MS = 5 * 60_000;
export const RECOVERY_WINDOW_MS = 24 * 60 * 60_000;

export interface LogReader extends ChainReader {
  /** Block timestamp in seconds. */
  getBlockTimestamp(blockNumber: bigint): Promise<bigint>;
  getLogs(args: { address: Address; event: typeof TRANSFER; args: { to: Address[] }; fromBlock: bigint; toBlock: bigint }): Promise<TransferLog[]>;
}

/** Adapts a viem client: strict decoding guarantees from/to/value; pending (null) logs are dropped. */
export function chainLogReader(client: PublicClient): LogReader {
  return {
    getChainId: () => client.getChainId(),
    getBlockNumber: () => client.getBlockNumber(),
    getTransactionReceipt: (a) => client.getTransactionReceipt(a),
    getTransaction: (a) => client.getTransaction(a),
    getBlockTimestamp: async (blockNumber) => (await client.getBlock({ blockNumber })).timestamp,
    async getLogs({ address, event, args, fromBlock, toBlock }) {
      const logs = await client.getLogs({ address, event, args, fromBlock, toBlock, strict: true });
      return logs.flatMap((l) => l.transactionHash && l.blockNumber !== null && l.blockHash && l.logIndex !== null
        ? [{ transactionHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, blockHash: l.blockHash, args: l.args }]
        : []);
    },
  };
}

export interface ScanReport {
  fromBlock: string;
  toBlock: string;
  logs: number;
  alreadyKnown: number;
  attemptsFinalised: number;
  syncRecovered: number;
  unmatched: number;
  skipped?: string;
}

/**
 * Scans the wallets of one workspace (opts.workspaceId, normally the signed-in user's), or of every workspace
 * when omitted (system jobs and tests). Each workspace keeps its own cursor.
 */
export async function scanSupplierTransfers(db: Db, reader: LogReader,
  opts: { isDemo?: boolean; fromBlock?: bigint; actor?: Actor; workspaceId?: string } = {}): Promise<ScanReport> {
  const actor = opts.actor ?? SYSTEM_ACTOR;
  const ws = opts.workspaceId ?? null;
  const wallets = await db.query<{ address: string; supplier_id: string; is_demo: boolean; created_at: string; workspace_id: string }>(
    `select w.address, w.supplier_id, s.is_demo, w.created_at, s.workspace_id from supplier_wallets w join suppliers s on s.id = w.supplier_id
     where s.is_demo = $1 and ($2::uuid is null or s.workspace_id = $2)`, [opts.isDemo ?? false, ws]);
  const head = await reader.getBlockNumber();
  const safeHead = head - (MIN_CONFIRMATIONS - 1n);
  if (!wallets.length) return { fromBlock: "-", toBlock: safeHead.toString(), logs: 0, alreadyKnown: 0, attemptsFinalised: 0, syncRecovered: 0, unmatched: 0, skipped: "No supplier wallets registered" };

  // The demo workspace (and an all-workspace scan) keeps the original cursor; other workspaces get their own.
  const base = ws && ws !== DEMO_WORKSPACE_ID ? `${CURSOR}:ws:${ws}` : CURSOR;
  const cursorKey = opts.isDemo ? `${base}:demo` : base;
  const [cur] = await db.query<{ last_block: string }>(`select last_block::text from scan_cursors where key = $1`, [cursorKey]);
  let from: bigint;
  if (opts.fromBlock !== undefined) from = opts.fromBlock;
  else if (cur) from = BigInt(cur.last_block) + 1n;
  else {
    // First scan: start near when the earliest wallet was registered (~1.9 s blocks, 1.5 s used to over-cover).
    const earliest = Math.min(...wallets.map((w) => new Date(w.created_at).getTime()));
    const back = BigInt(Math.ceil((Date.now() - earliest) / 1500)) + 200n;
    from = safeHead - (back < MAX_LOOKBACK ? back : MAX_LOOKBACK);
  }
  if (from < 0n) from = 0n;
  const report: ScanReport = { fromBlock: from.toString(), toBlock: safeHead.toString(), logs: 0, alreadyKnown: 0, attemptsFinalised: 0, syncRecovered: 0, unmatched: 0 };
  if (from > safeHead) return { ...report, skipped: "Up to date" };

  const byAddr = new Map(wallets.map((w) => [w.address.toLowerCase(), w]));
  const to = [...new Set(wallets.map((w) => getAddress(w.address)))];

  for (let start = from; start <= safeHead; start += MAX_LOG_RANGE) {
    const end = start + MAX_LOG_RANGE - 1n > safeHead ? safeHead : start + MAX_LOG_RANGE - 1n;
    const logs = await reader.getLogs({ address: TUSD8_ADDRESS, event: TRANSFER, args: { to }, fromBlock: start, toBlock: end });
    report.logs += logs.length;
    for (const log of logs) await handleLog(db, reader, actor, log, byAddr, report);
    await db.query(
      `insert into scan_cursors (key, last_block, updated_at) values ($1,$2,now())
       on conflict (key) do update set last_block = excluded.last_block, updated_at = now()`, [cursorKey, end]);
  }
  return report;
}

async function handleLog(
  db: Db, reader: LogReader, actor: Actor, log: TransferLog,
  byAddr: Map<string, { supplier_id: string; is_demo: boolean; workspace_id: string }>, report: ScanReport,
) {
  const hash = log.transactionHash.toLowerCase();
  const known = await db.query(`select 1 from verified_transfers where chain_id = $1 and tx_hash = $2 and log_index = $3`, [AEVUM_CHAIN_ID, hash, log.logIndex]);
  if (known.length) { report.alreadyKnown++; return; }

  // 1. A known attempt whose verification simply hasn't run yet.
  const [att] = await db.query<{ id: string }>(`select id from payment_attempts where tx_hash = $1`, [hash]);
  if (att) {
    await processAttempt(db, reader, att.id);
    report.attemptsFinalised++;
    return;
  }

  const wallet = byAddr.get(log.args.to.toLowerCase());
  if (!wallet) return;
  const transfer = {
    logIndex: log.logIndex, token: TUSD8_ADDRESS, from: getAddress(log.args.from), to: getAddress(log.args.to),
    value: log.args.value.toString(), chainId: AEVUM_CHAIN_ID, txHash: hash,
  };
  const evidence = {
    source: "chain scanner", tx_hash: hash, log_index: log.logIndex, block: log.blockNumber.toString(),
    from: transfer.from, to: transfer.to, amount: transfer.value, token: TUSD8_ADDRESS, chain_id: AEVUM_CHAIN_ID,
  };

  // Network I/O outside the transaction: when the transfer happened, for the recovery time window.
  const blockTime = new Date(Number(await reader.getBlockTimestamp(log.blockNumber)) * 1000);

  await db.tx(async (q) => {
    // 2. Application synchronization failure: an attempt for exactly this payment that never recorded its hash.
    //    Same workspace, payer (Transfer event `from`), approved recipient and amount; no hash yet; created shortly
    //    before the transfer. More than one candidate = ambiguous: never guess, keep it unmatched.
    const candidates = await q.query<{ id: string; invoice_id: string; supplier_id: string; recipient_address: string; payer_address: string; status: string; is_demo: boolean }>(
      `select id, invoice_id, supplier_id, recipient_address, payer_address, status, is_demo from payment_attempts
       where tx_hash is null and status in ('initiated','cancelled') and lower(recipient_address) = lower($1)
         and lower(payer_address) = lower($2) and amount = $3 and workspace_id = $4
         and created_at <= $5::timestamptz + make_interval(secs => $6::int)
         and created_at >= $5::timestamptz - make_interval(secs => $7::int)
       order by created_at desc`,
      [transfer.to, transfer.from, transfer.value, wallet.workspace_id, blockTime.toISOString(), RECOVERY_SKEW_MS / 1000, RECOVERY_WINDOW_MS / 1000]);
    if (candidates.length === 1) {
      const c = candidates[0]!;
      const ev: TxEvidence = {
        chainId: AEVUM_CHAIN_ID, txHash: hash as Hex, status: "confirmed", blockNumber: log.blockNumber.toString(), blockHash: log.blockHash,
        transfers: [{ logIndex: transfer.logIndex, token: transfer.token, from: transfer.from, to: transfer.to, value: transfer.value }],
        checkedAt: new Date().toISOString(),
      };
      await q.query(
        `update payment_attempts set tx_hash = $2, status = 'sync_recovered', verification = $3, last_checked_at = now(), updated_at = now(),
           error = 'Recovered from chain: the application never recorded this transaction hash' where id = $1`,
        [c.id, hash, JSON.stringify(ev)]);
      const vt = await ingestTransfer(q, { ...transfer, blockNumber: log.blockNumber.toString(), blockHash: log.blockHash }, "scanner", c.is_demo);
      const r = await reconcileOne(q, actor, { verifiedTransferId: vt, transfer, invoiceId: c.invoice_id, attemptId: c.id, approvedRecipient: c.recipient_address, expectedPayer: c.payer_address });
      await openException(q, actor, {
        type: "application_sync_failure", severity: "medium",
        title: "Payment confirmed on-chain but missing in SettleDesk",
        description: `Aevum shows ${formatToken(transfer.value)} from ${transfer.from} to ${transfer.to} in ${hash}, matching payment attempt ${c.id.slice(0, 8)} (${c.status}), ` +
          `but SettleDesk never recorded the transaction (e.g. the browser closed after signing). State was recovered from chain evidence. Reconciliation: ${r.decision?.outcome ?? "already reconciled"}.`,
        recommendedAction: "Confirm the recovered payment matches the payer's records. No funds need to move. Close once confirmed; investigate why the hash was not recorded if this repeats.",
      }, { invoiceId: c.invoice_id, supplierId: c.supplier_id, paymentAttemptId: c.id, verifiedTransferId: vt },
      { ...evidence, attempt_status_before: c.status, reconciliation_outcome: r.decision?.outcome ?? null }, `sync_failure:${AEVUM_CHAIN_ID}:${hash}:${log.logIndex}`, { isDemo: c.is_demo });
      await recordAudit(q, actor, {
        action: "payment.sync_recovered", entityType: "invoice", entityId: c.invoice_id,
        summary: `Recovered payment from chain evidence: ${hash} (${formatToken(transfer.value)}). The app had not recorded it.`,
        data: { attempt_id: c.id, ...evidence },
      });
      await recomputeInvoiceStatus(q, actor, c.invoice_id);
      report.syncRecovered++;
      return;
    }

    // 3. Unmatched: a valid transfer to a supplier wallet that SettleDesk can't confidently tie to an invoice.
    const vt = await ingestTransfer(q, { ...transfer, blockNumber: log.blockNumber.toString(), blockHash: log.blockHash }, "scanner", wallet.is_demo);
    const explanation = candidates.length > 1
      ? `Matches ${candidates.length} unsent payment attempts equally well, so it can't be assigned automatically.`
      : `No payment attempt in SettleDesk matches this transfer (payer ${transfer.from}, ${formatToken(transfer.value)}).`;
    const [res] = await q.query<{ id: string }>(
      `insert into reconciliation_results (verified_transfer_id, outcome, received_amount, explanation, details, is_demo, workspace_id)
       values ($1,'unmatched',$2,$3,$4,$5,$6) on conflict do nothing returning id`,
      [vt, transfer.value, `${formatToken(transfer.value)} arrived at a supplier wallet. ${explanation} Kept for manual review.`, JSON.stringify(evidence), wallet.is_demo, wallet.workspace_id]);
    await openException(q, actor, {
      type: "unmatched_transfer", severity: "medium", title: `Unmatched ${formatToken(transfer.value)} received by supplier wallet`,
      description: `${explanation} It may be a payment made outside SettleDesk, a payment for a different invoice, or unrelated.`,
      recommendedAction: "Ask the payer what it was for. If it settles an invoice, record that decision in the resolution note. SettleDesk will not assign or refund it automatically.",
    }, { supplierId: wallet.supplier_id, verifiedTransferId: vt, reconciliationResultId: res?.id ?? null },
    evidence, `unmatched_transfer:${AEVUM_CHAIN_ID}:${hash}:${log.logIndex}`, { isDemo: wallet.is_demo });
    report.unmatched++;
  });
}
