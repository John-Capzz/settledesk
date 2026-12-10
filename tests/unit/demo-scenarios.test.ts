/** LOCAL + SIMULATED: the labelled demo exception scenarios load through the real services. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type Db } from "@/lib/database/driver";
import { listExceptions } from "@/features/exceptions/service";
import { findInvoiceByReference } from "@/features/invoices/service";
import { loadDemoScenarios } from "@/features/demo/scenarios";

let db: Db;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.close(); });

describe("demo exception scenarios", () => {
  it("creates one exception of each kind, all flagged demo", async () => {
    const done = await loadDemoScenarios(db);
    expect(done).toHaveLength(7);
    const ex = await listExceptions(db, null);
    const types = new Set(ex.map((e) => e.type));
    for (const t of ["overpayment", "partial_payment", "duplicate_payment", "wrong_recipient", "failed_transaction", "application_sync_failure", "unmatched_transfer"]) {
      expect(types, t).toContain(t);
    }
    expect(ex.every((e) => e.is_demo)).toBe(true);
  });
  it("sets invoice states from evidence", async () => {
    expect((await findInvoiceByReference(db, "DEMO-PART-01", null))?.status).toBe("partially_paid");
    expect((await findInvoiceByReference(db, "DEMO-SYNC-01", null))?.status).toBe("paid");
  });
  it("refuses to load twice", async () => {
    await expect(loadDemoScenarios(db)).rejects.toThrow(/already loaded/);
  });
});
