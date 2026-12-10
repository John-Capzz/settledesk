/** Read model for reconciliation results (page + assistant). */
import type { Queryable } from "@/lib/database/driver";

export interface ReconciliationRow {
  id: string;
  outcome: string;
  explanation: string;
  expected_amount: string | null;
  received_amount: string;
  applied_amount: string;
  excess_amount: string;
  created_at: string;
  is_demo: boolean;
  invoice_id: string | null;
  invoice_reference: string | null;
  tx_hash: string | null;
  log_index: number | null;
  from_address: string | null;
  to_address: string | null;
  block_number: string | null;
  source: string | null;
}

export async function listReconciliation(q: Queryable, ws: string | null, f: { invoiceId?: string } = {}): Promise<ReconciliationRow[]> {
  const p: unknown[] = [ws];
  if (f.invoiceId) p.push(f.invoiceId);
  return q.query<ReconciliationRow>(`
    select r.id, r.outcome, r.explanation, r.expected_amount::text, r.received_amount::text, r.applied_amount::text, r.excess_amount::text,
      r.created_at, r.is_demo, r.invoice_id, i.reference as invoice_reference,
      coalesce(t.tx_hash, a.tx_hash) as tx_hash, t.log_index, t.from_address, t.to_address, t.block_number::text, t.source
    from reconciliation_results r
    left join verified_transfers t on t.id = r.verified_transfer_id
    left join payment_attempts a on a.id = r.payment_attempt_id
    left join invoices i on i.id = r.invoice_id
    where ($1::uuid is null or r.workspace_id = $1) ${f.invoiceId ? "and r.invoice_id = $2" : ""}
    order by r.created_at desc`, p);
}
