/**
 * Seed DEMONSTRATION data (every row is flagged is_demo and shown with a "Demo" tag).
 *   npm run db:seed        (stop `npm run dev` first when using the local PGlite database)
 *
 * GlobalParts Ltd is intentionally NOT seeded: registering it, its wallet and INV-2026-001 is the
 * live demo journey performed through the UI and paid on Aevum Testnet.
 * Demo wallet addresses are synthetic placeholders (0x5eed…) that nobody controls.
 */
import { createDb } from "../src/lib/database/driver";
import { DEMO_ACTORS } from "../src/lib/actor";
import { createSupplier } from "../src/features/suppliers/service";
import { approveInvoice, createInvoice, submitForApproval } from "../src/features/invoices/service";

const [operator, approver] = DEMO_ACTORS as [typeof DEMO_ACTORS[0], typeof DEMO_ACTORS[0]];
const db = await createDb(process.env.DATABASE_URL);

const existing = await db.query(`select 1 from suppliers where is_demo limit 1`);
if (existing.length) {
  console.log("Demo data already present. Nothing to do.");
  await db.close();
  process.exit(0);
}

const nordic = await createSupplier(db, operator, {
  name: "Nordic Fasteners AB", country: "Sweden", contactName: "Elin Berg", contactEmail: "ap@nordic-fasteners.example",
  walletAddress: "0x5eed000000000000000000000000000000000001", walletNote: "DEMO: synthetic address",
}, { isDemo: true });
const shenzhen = await createSupplier(db, operator, {
  name: "Shenzhen Circuit Co.", country: "China", contactName: "Li Wei", contactEmail: "finance@szcircuit.example",
  walletAddress: "0x5eed000000000000000000000000000000000002", walletNote: "DEMO: synthetic address",
}, { isDemo: true });
await createSupplier(db, operator, { name: "Andes Packaging SA", country: "Chile", contactEmail: "pagos@andespack.example" }, { isDemo: true });

const a = await createInvoice(db, operator, { supplierId: nordic.id, reference: "NF-88213", amount: "1,240.00", dueDate: "2026-12-20", description: "M8 stainless bolts, PO-771" }, { isDemo: true });
await submitForApproval(db, operator, a.id);
await approveInvoice(db, approver, a.id, "DEMO: matches PO-771 and goods receipt");

const b = await createInvoice(db, operator, { supplierId: shenzhen.id, reference: "SZC-2026-118", amount: "3,980.50", dueDate: "2027-01-05", description: "PCB assemblies batch 14" }, { isDemo: true });
await submitForApproval(db, operator, b.id);

await createInvoice(db, operator, { supplierId: shenzhen.id, reference: "SZC-2026-121", amount: "615.25", description: "Sample run, draft" }, { isDemo: true });

console.log("Seeded demo suppliers and invoices (all flagged is_demo).");
await db.close();
