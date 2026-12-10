/**
 * Applies reconciliation decisions to the database. Must be called inside a transaction.
 *
 * Idempotency layers:
 *  1. verified_transfers unique (chain_id, tx_hash, log_index)
 *  2. reconciliation_results unique per verified transfer (and per attempt for attempt-level outcomes)
 *  3. exceptions unique dedupe_key
 * A transfer that already has a result is skipped, so balances can never be counted twice.
 */
import type { Actor } from "@/lib/actor";
import type { Queryable } from "@/lib/database/driver";
import type { VerifiedTokenTransfer } from "@/lib/chain/verify";
import { formatToken } from "@/lib/money";
import { recordAudit } from "@/features/audit/service";
import { openException } from "@/features/exceptions/service";
import type { InvoiceStatus } from "@/features/invoices/service";
import { BLOCKING_EXCEPTIONS, deriveInvoiceStatus, reconcileTransfer, type Decision } from "./engine";

export interface ReconciledTransfer {
  verifiedTransferId: string;
  decision?: Decision;
  alreadyReconciled: boolean;
}

export interface InvoiceLock {
  id: string;
  reference: string;
  supplier_id: string;
  amount: string;
  settled_amount: string;
  status: InvoiceStatus;
  token_address: string;
  chain_id: number;
  is_demo: boolean;
}

export async function lockInvoice(q: Queryable, id: string): Promise<InvoiceLock> {
  const [inv] = await q.query<InvoiceLock>(
    `select id, reference, supplier_id, amount::text as amount, settled_amount::text as settled_amount, status, token_address, chain_id, is_demo
     from invoices where id = $1 for update`, [id]);
  if (!inv) throw new Error(`Invoice ${id} not found`);
  return inv;
}

/** Insert (or find) a verified transfer row. Returns its id. */
export async function ingestTransfer(
  q: Queryable, t: VerifiedTokenTransfer & { chainId: number; txHash: string; blockNumber: string; blockHash?: string | null },
  source: "attempt" | "scanner" | "demo_fixture", isDemo = false,
): Promise<string> {
  const ins = await q.query<{ id: string }>(
    `insert into verified_transfers (chain_id, tx_hash, log_index, block_number, block_hash, token_address, from_address, to_address, amount, source, is_demo)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     on conflict (chain_id, tx_hash, log_index) do nothing returning id`,
    [t.chainId, t.txHash.toLowerCase(), t.logIndex, t.blockNumber, t.blockHash ?? null, t.token, t.from, t.to, t.value, source, isDemo],
  );
  if (ins[0]) return ins[0].id;
  const [row] = await q.query<{ id: string }>(
    `select id from verified_transfers where chain_id=$1 and tx_hash=$2 and log_index=$3`, [t.chainId, t.txHash.toLowerCase(), t.logIndex]);
  return row!.id;
}

/** Reconcile one ingested transfer against an invoice (locked by the caller). */
export async function reconcileOne(
  q: Queryable, actor: Actor,
  args: { verifiedTransferId: string; transfer: VerifiedTokenTransfer & { chainId: number; txHash: string }; invoiceId: string; attemptId?: string | null; approvedRecipient: string;
    /** Payer recorded on the payment attempt; the Transfer event's `from` must match it. */
    expectedPayer: string | null },
): Promise<ReconciledTransfer> {
  const done = await q.query(`select 1 from reconciliation_results where verified_transfer_id = $1`, [args.verifiedTransferId]);
  if (done.length) return { verifiedTransferId: args.verifiedTransferId, alreadyReconciled: true };

  const inv = await lockInvoice(q, args.invoiceId);
  const wallets = await q.query<{ address: string; status: "active" | "revoked" }>(
    `select address, status from supplier_wallets where supplier_id = $1`, [inv.supplier_id]);
  const decision = reconcileTransfer(
    { chainId: args.transfer.chainId, token: args.transfer.token, from: args.transfer.from, to: args.transfer.to, value: BigInt(args.transfer.value) },
    { reference: inv.reference, chainId: inv.chain_id, token: inv.token_address, amount: BigInt(inv.amount), settledBefore: BigInt(inv.settled_amount),
      approvedRecipient: args.approvedRecipient, expectedPayer: args.expectedPayer, supplierWallets: wallets },
  );

  const [res] = await q.query<{ id: string }>(
    `insert into reconciliation_results (verified_transfer_id, payment_attempt_id, invoice_id, outcome, expected_amount, received_amount,
        applied_amount, excess_amount, explanation, details, is_demo)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [args.verifiedTransferId, args.attemptId ?? null, inv.id, decision.outcome, decision.expected, args.transfer.value,
      decision.applied, decision.excess, decision.explanation,
      JSON.stringify({ tx_hash: args.transfer.txHash, log_index: args.transfer.logIndex, from: args.transfer.from, to: args.transfer.to,
        approved_recipient: args.approvedRecipient, expected_payer: args.expectedPayer, settled_before: inv.settled_amount }), inv.is_demo],
  );

  if (decision.applied > 0n) {
    await q.query(`update invoices set settled_amount = settled_amount + $2, updated_at = now() where id = $1`, [inv.id, decision.applied]);
  }
  await recordAudit(q, actor, {
    action: "reconciliation.result", entityType: "invoice", entityId: inv.id,
    summary: `Reconciled ${formatToken(args.transfer.value)} (tx ${args.transfer.txHash.slice(0, 10)}…) to ${inv.reference}: ${decision.outcome}`,
    data: { outcome: decision.outcome, applied: decision.applied.toString(), excess: decision.excess.toString(), reconciliation_result_id: res!.id, tx_hash: args.transfer.txHash },
  });
  if (decision.exception) {
    await openException(q, actor, decision.exception,
      { invoiceId: inv.id, supplierId: inv.supplier_id, paymentAttemptId: args.attemptId, verifiedTransferId: args.verifiedTransferId, reconciliationResultId: res!.id },
      { outcome: decision.outcome, explanation: decision.explanation, tx_hash: args.transfer.txHash, log_index: args.transfer.logIndex,
        from: args.transfer.from, to: args.transfer.to, amount: args.transfer.value, expected: decision.expected.toString(),
        approved_recipient: args.approvedRecipient, chain_id: args.transfer.chainId, token: args.transfer.token },
      `${decision.exception.type}:${args.transfer.chainId}:${args.transfer.txHash.toLowerCase()}:${args.transfer.logIndex}`,
      { isDemo: inv.is_demo });
  }
  return { verifiedTransferId: args.verifiedTransferId, decision, alreadyReconciled: false };
}

/** Recompute an invoice's status from settled amount, open exceptions and in-flight attempts. */
export async function recomputeInvoiceStatus(q: Queryable, actor: Actor, invoiceId: string): Promise<InvoiceStatus> {
  const inv = await lockInvoice(q, invoiceId);
  const [flags] = await q.query<{ blocking: boolean; inflight: boolean }>(
    `select exists(select 1 from exceptions where invoice_id = $1 and type = any($2) and status in ('open','investigating','awaiting_action')) as blocking,
            exists(select 1 from payment_attempts where invoice_id = $1 and status in ('initiated','submitted','confirming')) as inflight`,
    [invoiceId, BLOCKING_EXCEPTIONS]);
  const next = deriveInvoiceStatus({
    amount: BigInt(inv.amount), settled: BigInt(inv.settled_amount), status: inv.status,
    hasBlockingException: flags!.blocking, hasInflightAttempt: flags!.inflight,
  });
  if (next !== inv.status) {
    await q.query(`update invoices set status = $2, updated_at = now() where id = $1`, [invoiceId, next]);
    await recordAudit(q, actor, {
      action: "invoice.status_changed", entityType: "invoice", entityId: invoiceId,
      summary: `${inv.reference}: ${inv.status} → ${next} (settled ${formatToken(inv.settled_amount)} of ${formatToken(inv.amount)})`,
      data: { from: inv.status, to: next, settled: inv.settled_amount },
    });
  }
  return next;
}
