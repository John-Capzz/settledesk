/**
 * "Getting started" for a workspace: each step's completion is derived from the workspace's real (non-demo)
 * records, so it tells a first-time user exactly what to do next. The shared demo uses demo-guide.ts instead.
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

export async function getJourney(q: Queryable, ws: string | null): Promise<JourneyStep[]> {
  // $1: the workspace (null = all). In the demo workspace, demo-scenario records don't count as progress.
  const [r] = await q.query<{
    supplier: string | null; supplier_with_wallet: string | null; invoice: string | null; submitted: string | null;
    approved: string | null; payable: string | null; paid_attempt: string | null; confirmed: string | null;
    reconciled: string | null; exception: string | null;
  }>(`
    select
      (select id from suppliers where ($1::uuid is null or workspace_id = $1) and not is_demo order by created_at desc limit 1) as supplier,
      (select s.id from suppliers s join supplier_wallets w on w.supplier_id = s.id and w.status = 'active'
         where ($1::uuid is null or s.workspace_id = $1) and not s.is_demo order by s.created_at desc limit 1) as supplier_with_wallet,
      (select id from invoices where ($1::uuid is null or workspace_id = $1) and not is_demo order by created_at desc limit 1) as invoice,
      (select id from invoices where ($1::uuid is null or workspace_id = $1) and not is_demo and status <> 'draft' order by created_at desc limit 1) as submitted,
      (select i.id from invoices i join invoice_approvals a on a.invoice_id = i.id and a.decision = 'approved'
         where ($1::uuid is null or i.workspace_id = $1) and not i.is_demo order by a.created_at desc limit 1) as approved,
      (select id from invoices where ($1::uuid is null or workspace_id = $1) and not is_demo and status in ('approved','partially_paid') order by updated_at desc limit 1) as payable,
      (select invoice_id from payment_attempts where ($1::uuid is null or workspace_id = $1) and not is_demo and tx_hash is not null order by created_at desc limit 1) as paid_attempt,
      (select invoice_id from payment_attempts where ($1::uuid is null or workspace_id = $1) and not is_demo and status = 'confirmed' order by updated_at desc limit 1) as confirmed,
      (select invoice_id from reconciliation_results where ($1::uuid is null or workspace_id = $1) and not is_demo and outcome = 'exact' order by created_at desc limit 1) as reconciled,
      (select id from exceptions where ($1::uuid is null or workspace_id = $1) and not is_demo order by created_at desc limit 1) as exception`, [ws]);
  const x = r!;
  const inv = (id: string | null) => (id ? `/invoices/${id}` : "/invoices");
  return [
    { key: "supplier", title: "Register a supplier", detail: "Add a supplier you pay, with its business details.", done: !!x.supplier, href: "/suppliers/new", cta: "Add supplier" },
    { key: "wallet", title: "Approve its Aevum wallet", detail: "Register the payment destination. This approves an address; it doesn't prove identity.", done: !!x.supplier_with_wallet, href: x.supplier ? `/suppliers/${x.supplier}` : "/suppliers", cta: "Add wallet" },
    { key: "invoice", title: "Create the invoice", detail: "The amount owed in tUSD8. Leave the number blank and it gets the next one in the series (INV-2026-001, 002, …).", done: !!x.invoice, href: x.supplier_with_wallet ? `/invoices/new?supplier=${x.supplier_with_wallet}` : "/invoices/new", cta: "Create invoice" },
    { key: "submit", title: "Submit for approval", detail: "The operator sends it to an approver.", done: !!x.submitted, href: inv(x.invoice), cta: "Open invoice" },
    { key: "approve", title: "Approved by a different person", detail: "Maker-checker: whoever prepared an invoice can't approve it. Invite an approver from Team, then they approve it.", done: !!x.approved, href: x.submitted ? inv(x.submitted) : "/team", cta: x.submitted ? "Review approval" : "Invite approver" },
    { key: "pay", title: "Pay from your wallet", detail: "Connect a browser wallet on Aevum Testnet and sign a tUSD8 transfer.", done: !!x.paid_attempt, href: x.payable ? `/invoices/${x.payable}/pay` : inv(x.approved), cta: "Review & pay" },
    { key: "verify", title: "Independent verification", detail: "SettleDesk reads the receipt from Aevum itself. A tx hash is not proof.", done: !!x.confirmed, href: "/payments", cta: "See payments" },
    { key: "reconcile", title: "Reconciled to the invoice", detail: "Token, recipient and amount matched; the invoice balance updates.", done: !!x.reconciled, href: x.reconciled ? inv(x.reconciled) : "/reconciliation", cta: "See result" },
    { key: "exception", title: "Investigate a mismatch", detail: "Mismatches (a partial or extra payment, a wrong wallet) open an exception with the evidence. Review and resolve it.", done: !!x.exception, href: "/exceptions", cta: "Exception centre" },
  ];
}
