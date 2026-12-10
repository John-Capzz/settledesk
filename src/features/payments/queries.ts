import type { Queryable } from "@/lib/database/driver";

export interface PaymentAttemptRow {
  id: string;
  invoice_id: string;
  invoice_reference: string;
  supplier_id: string;
  supplier_name: string;
  payer_address: string | null;
  recipient_address: string;
  amount: string;
  tx_hash: string | null;
  status: string;
  error: string | null;
  is_demo: boolean;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
  outcome: string | null;
}

export async function listAttempts(q: Queryable, ws: string | null, f: { supplierId?: string; invoiceId?: string; limit?: number } = {}): Promise<PaymentAttemptRow[]> {
  const where: string[] = [];
  const p: unknown[] = [];
  if (ws) { p.push(ws); where.push(`a.workspace_id = $${p.length}`); }
  if (f.supplierId) { p.push(f.supplierId); where.push(`a.supplier_id = $${p.length}`); }
  if (f.invoiceId) { p.push(f.invoiceId); where.push(`a.invoice_id = $${p.length}`); }
  p.push(f.limit ?? 200);
  return q.query<PaymentAttemptRow>(
    `select a.id, a.invoice_id, i.reference as invoice_reference, a.supplier_id, s.name as supplier_name,
       a.payer_address, a.recipient_address, a.amount::text as amount, a.tx_hash, a.status, a.error, a.is_demo,
       a.last_checked_at, a.created_at, a.updated_at,
       (select string_agg(distinct r.outcome, ',') from reconciliation_results r where r.payment_attempt_id = a.id) as outcome
     from payment_attempts a join invoices i on i.id = a.invoice_id join suppliers s on s.id = a.supplier_id
     ${where.length ? "where " + where.join(" and ") : ""} order by a.created_at desc limit $${p.length}`,
    p,
  );
}
