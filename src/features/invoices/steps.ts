/** Lifecycle stepper for an invoice, derived from its status, approvals and payment attempts. Pure. */
import type { StepState } from "@/components/ui";
import type { Invoice, InvoiceApproval } from "./service";
import type { PaymentAttemptRow } from "@/features/payments/queries";
import { formatToken } from "@/lib/money";

export function invoiceSteps(inv: Pick<Invoice, "status" | "amount" | "settled_amount">, approvals: Pick<InvoiceApproval, "decision">[], attempts: Pick<PaymentAttemptRow, "status" | "tx_hash">[]) {
  const s = inv.status;
  if (s === "cancelled") {
    return ["Created", "Approved", "Paid from wallet", "Verified on Aevum", "Reconciled"].map((label, i) => ({ label, state: (i === 0 ? "done" : "skipped") as StepState, hint: i === 0 ? "Cancelled" : undefined }));
  }
  const approved = approvals.some((a) => a.decision === "approved") && !["draft", "awaiting_approval"].includes(s);
  const sent = attempts.some((a) => a.tx_hash && ["submitted", "confirming", "confirmed", "not_found", "sync_recovered"].includes(a.status));
  const confirmed = attempts.some((a) => a.status === "confirmed" || a.status === "sync_recovered");
  const latest = attempts[0];
  const problem = latest && ["reverted", "not_found"].includes(latest.status);
  const settled = BigInt(inv.settled_amount);

  const step = (label: string, state: StepState, hint?: string) => ({ label, state, hint });
  return [
    step("Created", "done", s === "draft" ? "Draft" : undefined),
    step("Approved", approved ? "done" : s === "awaiting_approval" ? "current" : "todo", s === "awaiting_approval" ? "Waiting for an approver" : s === "draft" ? "Submit first" : undefined),
    step("Paid from wallet", sent ? "done" : approved ? (problem ? "attention" : "current") : "todo",
      problem ? (latest!.status === "reverted" ? "Last attempt reverted" : "Last attempt not found") : approved && !sent ? "Ready to pay" : undefined),
    step("Verified on Aevum", confirmed ? "done" : s === "awaiting_payment" ? "current" : "todo", s === "awaiting_payment" ? "Reading the receipt" : undefined),
    step("Reconciled", s === "paid" ? "done" : s === "exception" ? "attention" : s === "partially_paid" ? "current" : "todo",
      s === "paid" ? "Matched in full" : s === "exception" ? "Needs review" : s === "partially_paid" ? `${formatToken(BigInt(inv.amount) - settled)} still due` : undefined),
  ];
}
