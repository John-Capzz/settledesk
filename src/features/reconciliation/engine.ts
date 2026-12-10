/**
 * Deterministic reconciliation rules. PURE: no I/O, no clock, no randomness.
 * Same inputs always produce the same outcome, so reprocessing is safe and testable.
 *
 * Compares one verified tUSD8 Transfer (chain evidence) with one business obligation (invoice).
 */
import type { InvoiceStatus } from "@/features/invoices/service";
import { formatToken } from "@/lib/money";

export type Outcome =
  | "exact" | "partial" | "overpayment" | "duplicate"
  | "wrong_recipient" | "wrong_token" | "reverted" | "unmatched";

export type ExceptionType =
  | "partial_payment" | "overpayment" | "duplicate_payment" | "unmatched_transfer"
  | "wrong_recipient" | "failed_transaction" | "missing_confirmation" | "application_sync_failure";

export type Severity = "low" | "medium" | "high" | "critical";

export interface ExceptionDraft {
  type: ExceptionType;
  severity: Severity;
  title: string;
  description: string;
  recommendedAction: string;
}

export interface TransferFacts {
  chainId: number;
  token: string;
  from: string;
  to: string;
  value: bigint;
}

export interface ObligationFacts {
  reference: string;
  chainId: number;
  token: string;
  amount: bigint;
  /** Sum of amounts already applied to this invoice before this transfer. */
  settledBefore: bigint;
  /** Recipient snapshot on the approval that authorised payment. */
  approvedRecipient: string;
  /**
   * The payer wallet recorded on the payment attempt. A transfer counts only if the ERC-20 Transfer EVENT's `from`
   * equals it (never the transaction's top-level sender). null = no payer on record, so nothing can be attributed.
   */
  expectedPayer: string | null;
  /** Every wallet ever registered for the supplier (active and revoked), for better explanations. */
  supplierWallets: { address: string; status: "active" | "revoked" }[];
}

export interface Decision {
  outcome: Outcome;
  /** Amount counted toward the invoice. */
  applied: bigint;
  /** Amount received beyond what was owed (overpayment / duplicate). */
  excess: bigint;
  expected: bigint;
  explanation: string;
  exception?: ExceptionDraft;
}

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function reconcileTransfer(t: TransferFacts, o: ObligationFacts): Decision {
  const outstanding = o.amount > o.settledBefore ? o.amount - o.settledBefore : 0n;
  const base = { expected: outstanding, applied: 0n, excess: 0n };

  if (t.chainId !== o.chainId || !eq(t.token, o.token)) {
    return {
      ...base, outcome: "wrong_token",
      explanation: `Transfer used token ${t.token} on chain ${t.chainId}; invoice ${o.reference} expects tUSD8 (${o.token}) on chain ${o.chainId}. Nothing applied.`,
      exception: {
        type: "unmatched_transfer", severity: "high", title: `Wrong token for ${o.reference}`,
        description: `A confirmed transfer linked to ${o.reference} was not tUSD8 on Aevum Testnet.`,
        recommendedAction: "Confirm with the payer what was sent. Pay the invoice in tUSD8; arrange return of the wrong asset off-platform if needed.",
      },
    };
  }

  // Attribution: only the recorded payer's own transfers can settle this payment attempt.
  if (!o.expectedPayer || !eq(t.from, o.expectedPayer)) {
    return {
      ...base, outcome: "unmatched",
      explanation: `${formatToken(t.value)} from ${t.from} to ${t.to} appears in the transaction for ${o.reference}, but this payment was ` +
        `recorded from ${o.expectedPayer ?? "an unknown wallet"}. A transfer from a different payer is not counted toward the invoice. Nothing applied.`,
      exception: {
        type: "unmatched_transfer", severity: "high", title: `Transfer from a different payer in the payment for ${o.reference}`,
        description: `The transaction attached to this payment contains a verified tUSD8 transfer of ${formatToken(t.value)} from ${t.from} ` +
          `to ${t.to}. The payment attempt was recorded from ${o.expectedPayer ?? "an unknown wallet"}, so this transfer was not applied to ${o.reference}.`,
        recommendedAction: "Find out who sent it and why. If it was meant to settle this invoice, record that decision in the resolution note. SettleDesk will not count it automatically.",
      },
    };
  }

  if (!eq(t.to, o.approvedRecipient)) {
    const known = o.supplierWallets.find((w) => eq(w.address, t.to));
    const hint = known?.status === "revoked"
      ? " The recipient is a REVOKED former wallet of this supplier."
      : known ? "" : " The recipient is not any wallet registered for this supplier.";
    return {
      ...base, outcome: "wrong_recipient",
      explanation: `${formatToken(t.value)} went to ${t.to}, but the approved recipient for ${o.reference} is ${o.approvedRecipient}.${hint} Nothing applied to the invoice.`,
      exception: {
        type: "wrong_recipient", severity: "critical", title: `Payment for ${o.reference} sent to unapproved wallet`,
        description: `Verified transfer of ${formatToken(t.value)} to ${t.to} does not match the approved destination ${o.approvedRecipient}.${hint}`,
        recommendedAction: "Treat as a potential loss. Contact the recipient through a verified channel and request return. Do not re-pay until the cause is understood. SettleDesk will not move funds automatically.",
      },
    };
  }

  if (outstanding === 0n) {
    return {
      ...base, outcome: "duplicate", excess: t.value,
      explanation: `${o.reference} was already fully settled (${formatToken(o.settledBefore)} applied). This additional ${formatToken(t.value)} is a duplicate and was not counted.`,
      exception: {
        type: "duplicate_payment", severity: "high", title: `Duplicate payment on ${o.reference}`,
        description: `A further ${formatToken(t.value)} reached the supplier after the invoice was fully settled.`,
        recommendedAction: "Ask the supplier to return the duplicate or record it as a credit against a future invoice. No automatic refund.",
      },
    };
  }

  if (t.value === outstanding) {
    const completes = o.settledBefore > 0n;
    return {
      ...base, outcome: "exact", applied: t.value,
      explanation: completes
        ? `${formatToken(t.value)} settles the remaining balance of ${o.reference} (after ${formatToken(o.settledBefore)} earlier).`
        : `${formatToken(t.value)} to the approved wallet matches ${o.reference} exactly.`,
    };
  }

  if (t.value < outstanding) {
    const remaining = outstanding - t.value;
    return {
      ...base, outcome: "partial", applied: t.value,
      explanation: `${formatToken(t.value)} received against ${formatToken(outstanding)} outstanding. ${formatToken(remaining)} remains due.`,
      exception: {
        type: "partial_payment", severity: "medium", title: `Partial payment on ${o.reference}`,
        description: `Received ${formatToken(t.value)} of ${formatToken(outstanding)} outstanding; ${formatToken(remaining)} still owed.`,
        recommendedAction: `Confirm whether the shortfall is intentional (e.g. agreed instalment). If not, pay the remaining ${formatToken(remaining)}.`,
      },
    };
  }

  const excess = t.value - outstanding;
  return {
    ...base, outcome: "overpayment", applied: outstanding, excess,
    explanation: `${formatToken(t.value)} received against ${formatToken(outstanding)} outstanding. ${formatToken(outstanding)} applied; ${formatToken(excess)} excess flagged.`,
    exception: {
      type: "overpayment", severity: "high", title: `Overpayment on ${o.reference}`,
      description: `Supplier received ${formatToken(excess)} more than owed.`,
      recommendedAction: "Investigate the cause. Ask the supplier to return the excess or record it as a credit. No automatic refund.",
    },
  };
}

/** A reverted transaction moved nothing. */
export function reconcileReverted(reference: string): Decision {
  return {
    outcome: "reverted", applied: 0n, excess: 0n, expected: 0n,
    explanation: `The transaction reverted on-chain. EVM state and logs are rolled back, so no tUSD8 moved. ${reference} remains unpaid.`,
    exception: {
      type: "failed_transaction", severity: "medium", title: `Payment for ${reference} failed on-chain`,
      description: "The transaction receipt reports status reverted. No funds moved.",
      recommendedAction: "Check the payer's tUSD8 balance and gas, then start a new payment from the invoice.",
    },
  };
}

/** Exception types that block "paid" status until resolved. Partial payments do not: the invoice stays partially paid. */
export const BLOCKING_EXCEPTIONS: ExceptionType[] = ["overpayment", "duplicate_payment", "wrong_recipient", "unmatched_transfer"];

export function deriveInvoiceStatus(i: { amount: bigint; settled: bigint; status: InvoiceStatus; hasBlockingException: boolean; hasInflightAttempt: boolean }): InvoiceStatus {
  if (i.status === "cancelled" || i.status === "draft" || i.status === "awaiting_approval") return i.status;
  if (i.hasBlockingException) return "exception";
  if (i.settled >= i.amount) return "paid";
  if (i.hasInflightAttempt) return "awaiting_payment";
  if (i.settled > 0n) return "partially_paid";
  return "approved";
}
