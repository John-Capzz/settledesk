/**
 * Payment execution lifecycle (non-custodial: the user's browser wallet signs; the server never holds keys).
 *
 *   preparePayment  -> attempt 'initiated' (validated against the approval snapshot), BEFORE the wallet prompt
 *   attachTxHash    -> attempt 'submitted' (a hash is a claim, not proof)
 *   processAttempt  -> independent chain verification -> reconciliation -> invoice status
 *   cancelAttempt   -> user rejected in wallet / abandoned before any hash existed
 */
import { getAddress, isAddress } from "viem";
import { z } from "zod";
import type { Actor } from "@/lib/actor";
import { SYSTEM_ACTOR } from "@/lib/actor";
import type { Db } from "@/lib/database/driver";
import { DomainError } from "@/lib/errors";
import { AEVUM_CHAIN_ID, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import { TX_HASH_RE, verifyTransaction, type ChainReader, type TxEvidence } from "@/lib/chain/verify";
import { formatToken, toBaseUnits } from "@/lib/money";
import { recordAudit } from "@/features/audit/service";
import { currentApproval, getInvoice, outstanding } from "@/features/invoices/service";
import { activeWallet } from "@/features/suppliers/service";
import { openException, systemResolve } from "@/features/exceptions/service";
import { reconcileReverted, type Outcome } from "@/features/reconciliation/engine";
import { ingestTransfer, lockInvoice, recomputeInvoiceStatus, reconcileOne } from "@/features/reconciliation/service";

/** After this long with no trace on-chain, an attempt is flagged as missing confirmation (still re-checkable). */
export const NOT_FOUND_GRACE_MS = 10 * 60 * 1000;

export interface PaymentAttempt {
  id: string;
  invoice_id: string;
  supplier_id: string;
  wallet_id: string;
  payer_address: string | null;
  recipient_address: string;
  amount: string;
  token_address: string;
  chain_id: number;
  tx_hash: string | null;
  status: "initiated" | "submitted" | "confirming" | "confirmed" | "reverted" | "not_found" | "cancelled" | "sync_recovered";
  verification: TxEvidence | null;
  error: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaymentPlan {
  attemptId: string;
  recipient: `0x${string}`;
  amount: string; // base units
  token: `0x${string}`;
  chainId: number;
}

const INFLIGHT = ["initiated", "submitted", "confirming"];
const FINAL = ["confirmed", "reverted", "sync_recovered", "cancelled"];

export async function getAttempt(q: { query: Db["query"] }, id: string, ws: string | null = null): Promise<PaymentAttempt | undefined> {
  if (!z.string().uuid().safeParse(id).success) return undefined;
  return (await q.query<PaymentAttempt>(`select *, amount::text as amount from payment_attempts where id = $1 and ($2::uuid is null or workspace_id = $2)`, [id, ws]))[0];
}

/**
 * Pre-flight checks a server can make. (Chain, balance and gas are re-checked in the browser against the
 * connected wallet, and the transaction itself is verified independently afterwards.)
 */
export async function preparePayment(
  db: Db, actor: Actor, invoiceId: string, input: { payer: string; amount?: string },
): Promise<PaymentPlan> {
  if (!isAddress(input.payer ?? "", { strict: false })) throw new DomainError("Connect a valid wallet first.");
  const payer = getAddress(input.payer);
  return db.tx(async (q) => {
    const inv = await getInvoice(q, invoiceId, actor.workspaceId ?? null);
    if (!inv) throw new DomainError("Invoice not found.", "not_found");
    await lockInvoice(q, invoiceId);
    const inflight = await q.query(`select 1 from payment_attempts where invoice_id = $1 and status = any($2)`, [invoiceId, INFLIGHT]);
    if (inflight.length) throw new DomainError("A payment for this invoice is already in progress. Wait for it to be verified, or cancel it if it was never sent.");
    if (!["approved", "partially_paid"].includes(inv.status)) {
      throw new DomainError(inv.status === "paid"
        ? "This invoice is already settled. Paying again would be a duplicate."
        : `Invoice is ${inv.status.replace(/_/g, " ")}; it must be approved and unpaid to pay.`);
    }
    if (inv.chain_id !== AEVUM_CHAIN_ID || inv.token_address.toLowerCase() !== TUSD8_ADDRESS.toLowerCase()) {
      throw new DomainError("Invoice token/network is not tUSD8 on Aevum Testnet.");
    }
    const approval = await currentApproval(q, invoiceId);
    if (!approval?.recipient_address || !approval.wallet_id) throw new DomainError("No valid approval on record. Submit for approval again.");
    const wallet = await activeWallet(q, inv.supplier_id);
    if (!wallet || wallet.id !== approval.wallet_id || wallet.address.toLowerCase() !== approval.recipient_address.toLowerCase()) {
      throw new DomainError("The supplier's approved wallet changed after approval. Re-approval is required.");
    }
    const owed = outstanding(inv);
    if (owed <= 0n) throw new DomainError("Nothing outstanding on this invoice.");
    let amount = owed;
    if (input.amount !== undefined && input.amount.trim() !== "") {
      try { amount = toBaseUnits(input.amount); } catch (e) { throw new DomainError((e as Error).message); }
      if (amount <= 0n) throw new DomainError("Amount must be greater than zero.");
    }
    const [att] = await q.query<{ id: string }>(
      `insert into payment_attempts (invoice_id, supplier_id, wallet_id, payer_address, recipient_address, amount, token_address, chain_id, created_by, is_demo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [invoiceId, inv.supplier_id, wallet.id, payer, wallet.address, amount, TUSD8_ADDRESS, AEVUM_CHAIN_ID, actor.id || null, inv.is_demo],
    );
    const mismatch = amount !== owed;
    await recordAudit(q, actor, {
      action: "payment.initiated", entityType: "invoice", entityId: invoiceId,
      summary: `Payment attempt for ${inv.reference}: ${formatToken(amount)} from ${payer} to ${wallet.address}` +
        (mismatch ? ` (differs from ${formatToken(owed)} outstanding, entered deliberately)` : ""),
      data: { attempt_id: att!.id, amount: amount.toString(), outstanding: owed.toString(), payer, recipient: wallet.address, deliberate_mismatch: mismatch },
    });
    await recomputeInvoiceStatus(q, actor, invoiceId);
    return { attemptId: att!.id, recipient: wallet.address as `0x${string}`, amount: amount.toString(), token: TUSD8_ADDRESS, chainId: AEVUM_CHAIN_ID };
  });
}

export async function attachTxHash(db: Db, actor: Actor, attemptId: string, txHash: string): Promise<void> {
  if (!TX_HASH_RE.test(txHash)) throw new DomainError("Invalid transaction hash.");
  const hash = txHash.toLowerCase();
  await db.tx(async (q) => {
    const a = await getAttempt(q, attemptId, actor.workspaceId ?? null);
    if (!a) throw new DomainError("Payment attempt not found.", "not_found");
    if (a.tx_hash === hash) return; // idempotent repeat
    if (a.tx_hash) throw new DomainError("This attempt already has a different transaction.");
    if (a.status !== "initiated" && a.status !== "cancelled") throw new DomainError(`Attempt is ${a.status}.`);
    const clash = await q.query(`select 1 from payment_attempts where tx_hash = $1`, [hash]);
    if (clash.length) throw new DomainError("That transaction is already linked to another payment.");
    // A wallet can return a hash after the user's tab marked the attempt cancelled; the hash still wins.
    await q.query(`update payment_attempts set tx_hash=$2, status='submitted', updated_at=now(), error=null where id=$1`, [attemptId, hash]);
    await recordAudit(q, actor, {
      action: "payment.submitted", entityType: "invoice", entityId: a.invoice_id,
      summary: `Wallet returned transaction ${hash} for ${formatToken(a.amount)}. Awaiting independent verification.`,
      data: { attempt_id: attemptId, tx_hash: hash },
    });
    await recomputeInvoiceStatus(q, actor, a.invoice_id);
  });
}

export async function cancelAttempt(db: Db, actor: Actor, attemptId: string, reason: string): Promise<void> {
  await db.tx(async (q) => {
    const a = await getAttempt(q, attemptId, actor.workspaceId ?? null);
    if (!a) throw new DomainError("Payment attempt not found.", "not_found");
    if (a.status !== "initiated") return; // has a hash or is final: nothing to cancel
    await q.query(`update payment_attempts set status='cancelled', error=$2, updated_at=now() where id=$1`, [attemptId, reason.slice(0, 500)]);
    await recordAudit(q, actor, {
      action: "payment.cancelled", entityType: "invoice", entityId: a.invoice_id,
      summary: `Payment attempt cancelled before submission: ${reason.slice(0, 200)}`, data: { attempt_id: attemptId },
    });
    await recomputeInvoiceStatus(q, actor, a.invoice_id);
  });
}

export interface ProcessResult {
  status: PaymentAttempt["status"];
  evidence?: TxEvidence;
  outcomes: Outcome[];
  explanation?: string;
  alreadyFinal?: boolean;
}

/**
 * Verify an attempt on-chain and reconcile it. Safe to call any number of times.
 * `now` is injectable for tests.
 */
export async function processAttempt(db: Db, reader: ChainReader, attemptId: string, now = Date.now()): Promise<ProcessResult> {
  const actor = SYSTEM_ACTOR;
  const a0 = await getAttempt(db, attemptId);
  if (!a0) throw new DomainError("Payment attempt not found.", "not_found");
  if (!a0.tx_hash) return { status: a0.status, outcomes: [] };
  if (FINAL.includes(a0.status) && a0.status !== "cancelled") return { status: a0.status, outcomes: [], alreadyFinal: true, evidence: a0.verification ?? undefined };

  // Network I/O outside the DB transaction.
  const ev = await verifyTransaction(reader, a0.tx_hash);

  return db.tx(async (q) => {
    await lockInvoice(q, a0.invoice_id);
    const a = (await getAttempt(q, attemptId))!;
    if (FINAL.includes(a.status) && a.status !== "cancelled") return { status: a.status, outcomes: [], alreadyFinal: true, evidence: a.verification ?? undefined };
    const save = (status: PaymentAttempt["status"], error: string | null = null) =>
      q.query(`update payment_attempts set status=$2, verification=$3, last_checked_at=now(), error=$4, updated_at=now() where id=$1`,
        [attemptId, status, JSON.stringify(ev), error]);

    switch (ev.status) {
      case "rpc_error":
      case "wrong_chain":
        // Unknown. Do not change the attempt's state; just record that we could not tell.
        await q.query(`update payment_attempts set last_checked_at=now(), error=$2 where id=$1`, [attemptId, `${ev.status}: ${ev.error ?? ""}`]);
        return { status: a.status, evidence: ev, outcomes: [], explanation: "Could not reach Aevum reliably. Status unknown, not failed. Will retry." };

      case "pending":
      case "confirming": {
        const next = ev.status === "pending" ? "submitted" : "confirming";
        await save(next);
        if (a.status === "not_found") {
          await systemResolve(q, actor, `missing_confirmation:${attemptId}`, `Transaction ${a.tx_hash} is now visible on-chain (${ev.status}).`);
        }
        await recomputeInvoiceStatus(q, actor, a.invoice_id);
        return { status: next, evidence: ev, outcomes: [] };
      }

      case "not_found": {
        const age = now - new Date(a.updated_at).getTime();
        if (age < NOT_FOUND_GRACE_MS) {
          await q.query(`update payment_attempts set last_checked_at=now() where id=$1`, [attemptId]);
          return { status: a.status, evidence: ev, outcomes: [], explanation: "Not visible on-chain yet. Still waiting." };
        }
        if (a.status !== "not_found") {
          await save("not_found", "Transaction not found on Aevum after the grace period");
          await openException(q, actor, {
            type: "missing_confirmation", severity: "medium", title: "Payment not found on-chain",
            description: `The wallet returned ${a.tx_hash}, but Aevum has no record of it after ${NOT_FOUND_GRACE_MS / 60000} minutes.`,
            recommendedAction: "Check the wallet's activity for a dropped or replaced transaction. Re-check before paying again, so a late confirmation is not paid twice.",
          }, { invoiceId: a.invoice_id, supplierId: a.supplier_id, paymentAttemptId: attemptId },
          { tx_hash: a.tx_hash, checked_at: ev.checkedAt, rpc_status: ev.status }, `missing_confirmation:${attemptId}`, { isDemo: a.is_demo });
          await recomputeInvoiceStatus(q, actor, a.invoice_id);
        }
        return { status: "not_found", evidence: ev, outcomes: [], explanation: "No record on Aevum. Flagged as missing confirmation; status unknown, not failed." };
      }

      case "reverted": {
        await save("reverted", "Transaction reverted on-chain");
        const d = reconcileReverted((await q.query<{ reference: string }>(`select reference from invoices where id=$1`, [a.invoice_id]))[0]!.reference);
        const [res] = await q.query<{ id: string }>(
          `insert into reconciliation_results (payment_attempt_id, invoice_id, outcome, explanation, details, is_demo)
           values ($1,$2,'reverted',$3,$4,$5) on conflict do nothing returning id`,
          [attemptId, a.invoice_id, d.explanation, JSON.stringify({ tx_hash: a.tx_hash, block: ev.blockNumber }), a.is_demo]);
        await recordAudit(q, actor, {
          action: "payment.verified", entityType: "invoice", entityId: a.invoice_id,
          summary: `Transaction ${a.tx_hash} REVERTED at block ${ev.blockNumber}. No funds moved.`,
          data: { attempt_id: attemptId, status: "reverted", block: ev.blockNumber },
        });
        await openException(q, actor, d.exception!, { invoiceId: a.invoice_id, supplierId: a.supplier_id, paymentAttemptId: attemptId, reconciliationResultId: res?.id },
          { tx_hash: a.tx_hash, receipt_status: "reverted", block: ev.blockNumber }, `failed_transaction:${attemptId}`, { isDemo: a.is_demo });
        await recomputeInvoiceStatus(q, actor, a.invoice_id);
        return { status: "reverted", evidence: ev, outcomes: ["reverted"], explanation: d.explanation };
      }

      case "confirmed": {
        if (a.status === "not_found") {
          await systemResolve(q, actor, `missing_confirmation:${attemptId}`, `Transaction ${a.tx_hash} later confirmed at block ${ev.blockNumber}.`);
        }
        const supplierWallets = (await q.query<{ address: string }>(`select lower(address) as address from supplier_wallets where supplier_id=$1`, [a.supplier_id]))
          .map((w) => w.address);
        const payer = a.payer_address?.toLowerCase();
        // Transfers this payment plausibly involves: from the payer, or into one of this supplier's wallets. Each is
        // reconciled on its own; the engine applies only those whose Transfer event comes from the recorded payer and
        // goes to the approved recipient. Others keep their evidence and open an exception.
        const relevant = ev.transfers.filter((t) => t.from.toLowerCase() === payer || supplierWallets.includes(t.to.toLowerCase()));
        const outcomes: Outcome[] = [];
        const explanations: string[] = [];

        if (relevant.length === 0) {
          const explanation = "Transaction confirmed, but it contains no tUSD8 transfer from the payer. Nothing applied.";
          const [res] = await q.query<{ id: string }>(
            `insert into reconciliation_results (payment_attempt_id, invoice_id, outcome, explanation, details, is_demo)
             values ($1,$2,'wrong_token',$3,$4,$5) on conflict do nothing returning id`,
            [attemptId, a.invoice_id, explanation, JSON.stringify({ tx_hash: a.tx_hash, transfers_in_receipt: ev.transfers.length }), a.is_demo]);
          await openException(q, actor, {
            type: "unmatched_transfer", severity: "high", title: "Confirmed transaction moved no tUSD8",
            description: explanation, recommendedAction: "Inspect the transaction on the explorer. The invoice remains unpaid.",
          }, { invoiceId: a.invoice_id, supplierId: a.supplier_id, paymentAttemptId: attemptId, reconciliationResultId: res?.id },
          { tx_hash: a.tx_hash, block: ev.blockNumber, tx_to: ev.txTo }, `no_transfer:${attemptId}`, { isDemo: a.is_demo });
          outcomes.push("wrong_token");
          explanations.push(explanation);
        }

        for (const t of relevant) {
          const vtId = await ingestTransfer(q, { ...t, chainId: ev.chainId, txHash: a.tx_hash!, blockNumber: ev.blockNumber!, blockHash: ev.blockHash }, "attempt", a.is_demo);
          const r = await reconcileOne(q, actor, {
            verifiedTransferId: vtId, transfer: { ...t, chainId: ev.chainId, txHash: a.tx_hash! },
            invoiceId: a.invoice_id, attemptId, approvedRecipient: a.recipient_address, expectedPayer: a.payer_address,
          });
          if (r.decision) { outcomes.push(r.decision.outcome); explanations.push(r.decision.explanation); }
        }

        const fromMismatch = ev.txFrom && payer && ev.txFrom.toLowerCase() !== payer;
        await save("confirmed", fromMismatch ? `Signed by ${ev.txFrom}, expected payer ${a.payer_address}` : null);
        await recordAudit(q, actor, {
          action: "payment.verified", entityType: "invoice", entityId: a.invoice_id,
          summary: `Verified on Aevum: ${a.tx_hash} confirmed at block ${ev.blockNumber} (${ev.confirmations} confirmations), ${relevant.length} tUSD8 transfer(s). Outcome: ${outcomes.join(", ") || "none"}.`,
          data: { attempt_id: attemptId, block: ev.blockNumber, confirmations: ev.confirmations, transfers: relevant, outcomes },
        });
        await recomputeInvoiceStatus(q, actor, a.invoice_id);
        return { status: "confirmed", evidence: ev, outcomes, explanation: explanations.join(" ") };
      }
    }
  });
}
