/** LOCAL: business workflow against an in-memory Postgres (PGlite). No network. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type Db } from "@/lib/database/driver";
import { DEMO_ACTORS } from "@/lib/actor";
import { changeWallet, createSupplier, listWallets, registerWallet } from "@/features/suppliers/service";
import { approveInvoice, cancelInvoice, createInvoice, getInvoice, submitForApproval } from "@/features/invoices/service";
import { listAudit } from "@/features/audit/service";

const operator = DEMO_ACTORS[0]!;
const approver = DEMO_ACTORS[1]!;
const W1 = "0xDe862cE5e397c95D35d0aCb395538ee9b53f760C";
const W2 = "0x2E802a6216eE91624868F0C660156662ab223a14";

let db: Db;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.close(); });

describe("supplier → wallet → invoice → approval", () => {
  let supplierId = "";
  let invoiceId = "";

  it("creates a supplier and audits it", async () => {
    const s = await createSupplier(db, operator, { name: "GlobalParts Ltd", country: "Germany", contactEmail: "ap@globalparts.example" });
    supplierId = s.id;
    expect(s.reference).toMatch(/^SUP-\d{4}$/);
    const audit = await listAudit(db, null, { entityIds: [s.id] });
    expect(audit.map((a) => a.action)).toContain("supplier.created");
  });

  it("rejects invalid wallet addresses", async () => {
    await expect(registerWallet(db, operator, supplierId, "0x123")).rejects.toThrow(/valid 0x wallet/);
  });

  it("registers the approved wallet (checksummed)", async () => {
    const w = await registerWallet(db, operator, supplierId, W1.toLowerCase());
    expect(w.address).toBe(W1);
    await expect(registerWallet(db, operator, supplierId, W2)).rejects.toThrow(/already has an approved wallet/);
  });

  it("creates an invoice with exact base units", async () => {
    const inv = await createInvoice(db, operator, { supplierId, reference: "INV-2026-001", amount: "2,500", dueDate: "2026-12-31" });
    invoiceId = inv.id;
    expect(inv.amount).toBe("2500000000");
    expect(inv.status).toBe("draft");
    await expect(createInvoice(db, operator, { supplierId, reference: "inv-2026-001", amount: "1" })).rejects.toThrow(/already exists/);
    await expect(createInvoice(db, operator, { supplierId, reference: "X", amount: "1.0000001" })).rejects.toThrow(/decimal places/);
  });

  it("enforces approval rules: role and maker-checker", async () => {
    await expect(approveInvoice(db, approver, invoiceId)).rejects.toThrow(/not awaiting approval/);
    await submitForApproval(db, operator, invoiceId);
    await expect(approveInvoice(db, operator, invoiceId)).rejects.toThrow(/Only an approver/);
    await approveInvoice(db, approver, invoiceId, "Matches PO-778");
    expect((await getInvoice(db, invoiceId))!.status).toBe("approved");
  });

  it("maker cannot approve own invoice", async () => {
    const inv = await createInvoice(db, approver, { supplierId, reference: "INV-SELF", amount: "1" });
    await submitForApproval(db, approver, inv.id);
    await expect(approveInvoice(db, approver, inv.id)).rejects.toThrow(/maker-checker/);
    await cancelInvoice(db, approver, inv.id, "test cleanup");
  });

  it("wallet change: approver only, needs reason, revokes old, forces re-approval, audited", async () => {
    await expect(changeWallet(db, operator, supplierId, W2, "Supplier bank update")).rejects.toThrow(/Only an approver/);
    await expect(changeWallet(db, approver, supplierId, W2, "")).rejects.toThrow(/reason/);
    const r = await changeWallet(db, approver, supplierId, W2, "Supplier letter dated 2026-12-09");
    expect(r.reopenedInvoices).toEqual(["INV-2026-001"]);
    expect((await getInvoice(db, invoiceId))!.status).toBe("awaiting_approval");
    const wallets = await listWallets(db, supplierId);
    expect(wallets.filter((w) => w.status === "active").map((w) => w.address)).toEqual([W2]);
    expect(wallets.find((w) => w.address === W1)!.status).toBe("revoked");
    const actions = (await listAudit(db, null, { entityIds: [supplierId] })).map((a) => a.action);
    expect(actions).toContain("supplier.wallet_changed");
  });

  it("audit log is append-only at the database level", async () => {
    await expect(db.query(`update audit_logs set summary = 'tampered'`)).rejects.toThrow(/append-only/);
    await expect(db.query(`delete from audit_logs`)).rejects.toThrow(/append-only/);
  });

  it("there is no way to mark an invoice paid without settlement", async () => {
    const invoices = await import("@/features/invoices/service");
    expect(Object.keys(invoices).filter((k) => /paid/i.test(k))).toEqual([]);
  });
});
