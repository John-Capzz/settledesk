/**
 * The demo journey (Apex Imports pays GlobalParts Ltd), with each step's completion derived from real,
 * non-demo records. Tells a first-time user exactly what to do next.
 */
import type { Queryable } from "@/lib/database/driver";

export interface JourneyStep {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  href: string;
  cta: string;
}

export async function getJourney(q: Queryable): Promise<JourneyStep[]> {
  const [r] = await q.query<{
    supplier: string | null; supplier_with_wallet: string | null; invoice: string | null; submitted: string | null;
    approved: string | null; payable: string | null; paid_attempt: string | null; confirmed: string | null;
    reconciled: string | null; exception: string | null;
  }>(`
    select
      (select id from suppliers where not is_demo order by created_at desc limit 1) as supplier,
      (select s.id from suppliers s join supplier_wallets w on w.supplier_id = s.id and w.status = 'active'
         where not s.is_demo order by s.created_at desc limit 1) as supplier_with_wallet,
      (select id from invoices where not is_demo order by created_at desc limit 1) as invoice,
      (select id from invoices where not is_demo and status <> 'draft' order by created_at desc limit 1) as submitted,
      (select i.id from invoices i join invoice_approvals a on a.invoice_id = i.id and a.decision = 'approved'
         where not i.is_demo order by a.created_at desc limit 1) as approved,
      (select id from invoices where not is_demo and status in ('approved','partially_paid') order by updated_at desc limit 1) as payable,
      (select invoice_id from payment_attempts where not is_demo and tx_hash is not null order by created_at desc limit 1) as paid_attempt,
      (select invoice_id from payment_attempts where not is_demo and status = 'confirmed' order by updated_at desc limit 1) as confirmed,
      (select invoice_id from reconciliation_results where not is_demo and outcome = 'exact' order by created_at desc limit 1) as reconciled,
      (select id from exceptions where not is_demo order by created_at desc limit 1) as exception`);
  const x = r!;
  const inv = (id: string | null) => (id ? `/invoices/${id}` : "/invoices");
  return [
    { key: "supplier", title: "Register the supplier", detail: "Add GlobalParts Ltd with its business details.", done: !!x.supplier, href: "/suppliers/new", cta: "Add supplier" },
    { key: "wallet", title: "Approve its Aevum wallet", detail: "Register the payment destination. This approves an address; it doesn't prove identity.", done: !!x.supplier_with_wallet, href: x.supplier ? `/suppliers/${x.supplier}` : "/suppliers", cta: "Add wallet" },
    { key: "invoice", title: "Create the invoice", detail: "INV-2026-001 with the amount owed in tUSD8.", done: !!x.invoice, href: x.supplier_with_wallet ? `/invoices/new?supplier=${x.supplier_with_wallet}` : "/invoices/new", cta: "Create invoice" },
    { key: "submit", title: "Submit for approval", detail: "The operator sends it to an approver.", done: !!x.submitted, href: inv(x.invoice), cta: "Open invoice" },
    { key: "approve", title: "Approve as a different person", detail: "Switch to Daniel (Approver) in the top bar. Maker-checker is enforced.", done: !!x.approved, href: inv(x.submitted ?? x.invoice), cta: "Review approval" },
    { key: "pay", title: "Pay from your wallet", detail: "Connect a browser wallet on Aevum Testnet and sign a tUSD8 transfer.", done: !!x.paid_attempt, href: x.payable ? `/invoices/${x.payable}/pay` : inv(x.approved), cta: "Review & pay" },
    { key: "verify", title: "Independent verification", detail: "SettleDesk reads the receipt from Aevum itself. A tx hash is not proof.", done: !!x.confirmed, href: "/payments", cta: "See payments" },
    { key: "reconcile", title: "Reconciled to the invoice", detail: "Token, recipient and amount matched; the invoice balance updates.", done: !!x.reconciled, href: x.reconciled ? inv(x.reconciled) : "/reconciliation", cta: "See result" },
    { key: "exception", title: "Investigate a mismatch", detail: "Pay a different amount on a second invoice, or load demo scenarios, then review the exception.", done: !!x.exception, href: "/exceptions", cta: "Exception centre" },
  ];
}
