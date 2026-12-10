/** SIMULATED: pure reconciliation rules with deterministic fixtures. */
import { describe, expect, it } from "vitest";
import { deriveInvoiceStatus, reconcileReverted, reconcileTransfer, type ObligationFacts } from "@/features/reconciliation/engine";
import { TUSD8_ADDRESS } from "@/lib/chain/aevum";

const SUPPLIER = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";
const OLD = "0x1111111111111111111111111111111111111111";
const STRANGER = "0x9999999999999999999999999999999999999999";
const PAYER = "0x2E802a6216eE91624868F0C660156662ab223a14";

const inv = (over: Partial<ObligationFacts> = {}): ObligationFacts => ({
  reference: "INV-2026-001", chainId: 44005, token: TUSD8_ADDRESS, amount: 2_500_000n, settledBefore: 0n,
  approvedRecipient: SUPPLIER, expectedPayer: PAYER,
  supplierWallets: [{ address: SUPPLIER, status: "active" }, { address: OLD, status: "revoked" }],
  ...over,
});
const tx = (value: bigint, to = SUPPLIER, token = TUSD8_ADDRESS, chainId = 44005) => ({ chainId, token, from: PAYER, to, value });

describe("reconcileTransfer", () => {
  it("a transfer whose event sender is not the recorded payer is unmatched and applies nothing", () => {
    const d = reconcileTransfer({ ...tx(2_500_000n), from: STRANGER }, inv());
    expect(d).toMatchObject({ outcome: "unmatched", applied: 0n, excess: 0n });
    expect(d.exception?.type).toBe("unmatched_transfer");
    expect(reconcileTransfer(tx(2_500_000n), inv({ expectedPayer: null })).outcome).toBe("unmatched");
    expect(reconcileTransfer({ ...tx(2_500_000n), from: PAYER.toLowerCase() }, inv()).outcome).toBe("exact");
  });
  it("exact match", () => {
    const d = reconcileTransfer(tx(2_500_000n), inv());
    expect(d).toMatchObject({ outcome: "exact", applied: 2_500_000n, excess: 0n });
    expect(d.exception).toBeUndefined();
  });

  it("recipient match is case-insensitive", () => {
    expect(reconcileTransfer(tx(2_500_000n, SUPPLIER.toLowerCase()), inv()).outcome).toBe("exact");
  });

  it("partial payment: applies amount, keeps remainder, opens medium exception", () => {
    const d = reconcileTransfer(tx(1_000_000n), inv());
    expect(d).toMatchObject({ outcome: "partial", applied: 1_000_000n, excess: 0n });
    expect(d.exception).toMatchObject({ type: "partial_payment", severity: "medium" });
    expect(d.explanation).toContain("1.50 tUSD8 remains due");
  });

  it("second instalment completing a partial is exact", () => {
    const d = reconcileTransfer(tx(1_500_000n), inv({ settledBefore: 1_000_000n }));
    expect(d).toMatchObject({ outcome: "exact", applied: 1_500_000n });
  });

  it("overpayment: applies only outstanding, flags excess", () => {
    const d = reconcileTransfer(tx(3_000_000n), inv());
    expect(d).toMatchObject({ outcome: "overpayment", applied: 2_500_000n, excess: 500_000n });
    expect(d.exception?.type).toBe("overpayment");
  });

  it("overpayment after partial uses remaining balance", () => {
    const d = reconcileTransfer(tx(2_000_000n), inv({ settledBefore: 1_000_000n }));
    expect(d).toMatchObject({ outcome: "overpayment", applied: 1_500_000n, excess: 500_000n });
  });

  it("duplicate: invoice already settled, nothing double-counted", () => {
    const d = reconcileTransfer(tx(2_500_000n), inv({ settledBefore: 2_500_000n }));
    expect(d).toMatchObject({ outcome: "duplicate", applied: 0n, excess: 2_500_000n });
    expect(d.exception?.type).toBe("duplicate_payment");
  });

  it("wrong recipient: nothing applied, critical exception", () => {
    const d = reconcileTransfer(tx(2_500_000n, STRANGER), inv());
    expect(d).toMatchObject({ outcome: "wrong_recipient", applied: 0n });
    expect(d.exception).toMatchObject({ type: "wrong_recipient", severity: "critical" });
    expect(d.explanation).toContain("not any wallet registered");
  });

  it("wrong recipient: identifies a revoked former wallet", () => {
    expect(reconcileTransfer(tx(2_500_000n, OLD), inv()).explanation).toContain("REVOKED");
  });

  it("wrong token: nothing applied", () => {
    const d = reconcileTransfer(tx(2_500_000n, SUPPLIER, "0x3333333333333333333333333333333333333333"), inv());
    expect(d).toMatchObject({ outcome: "wrong_token", applied: 0n });
  });

  it("wrong chain counts as wrong token", () => {
    expect(reconcileTransfer(tx(2_500_000n, SUPPLIER, TUSD8_ADDRESS, 1), inv()).outcome).toBe("wrong_token");
  });

  it("is deterministic", () => {
    expect(reconcileTransfer(tx(1n), inv())).toEqual(reconcileTransfer(tx(1n), inv()));
  });
});

describe("reconcileReverted", () => {
  it("never applies funds", () => {
    const d = reconcileReverted("INV-1");
    expect(d).toMatchObject({ outcome: "reverted", applied: 0n });
    expect(d.exception?.type).toBe("failed_transaction");
  });
});

describe("deriveInvoiceStatus", () => {
  const base = { amount: 100n, settled: 0n, status: "approved" as const, hasBlockingException: false, hasInflightAttempt: false };
  it("paid only when fully settled", () => {
    expect(deriveInvoiceStatus({ ...base, settled: 100n })).toBe("paid");
    expect(deriveInvoiceStatus({ ...base, settled: 40n })).toBe("partially_paid");
    expect(deriveInvoiceStatus(base)).toBe("approved");
  });
  it("blocking exception overrides paid", () => {
    expect(deriveInvoiceStatus({ ...base, settled: 100n, hasBlockingException: true })).toBe("exception");
  });
  it("in-flight attempt shows awaiting payment", () => {
    expect(deriveInvoiceStatus({ ...base, hasInflightAttempt: true })).toBe("awaiting_payment");
  });
  it("never moves cancelled or pre-approval invoices", () => {
    expect(deriveInvoiceStatus({ ...base, status: "cancelled", settled: 100n })).toBe("cancelled");
    expect(deriveInvoiceStatus({ ...base, status: "awaiting_approval" })).toBe("awaiting_approval");
  });
});
