/**
 * Invoices / payables.
 *
 * There is intentionally NO function that marks an invoice paid. "paid" / "partially_paid" are set only
 * by the reconciliation engine from verified chain evidence.
 */
import { z } from "zod";
import { canApprove, type Actor } from "@/lib/actor";
import type { Db, Queryable } from "@/lib/database/driver";
import { DomainError } from "@/lib/errors";
import { firstIssue, invoiceInput } from "@/lib/validation";
import { AEVUM_CHAIN_ID, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import { formatToken } from "@/lib/money";
import { recordAudit } from "@/features/audit/service";
import { activeWallet, getSupplier } from "@/features/suppliers/service";

export type InvoiceStatus =
  | "draft" | "awaiting_approval" | "approved" | "awaiting_payment"
  | "partially_paid" | "paid" | "exception" | "cancelled";

export interface Invoice {
  id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_reference: string;
  reference: string;
  description: string | null;
  amount: string;
  settled_amount: string;
  token_address: string;
  chain_id: number;
  due_date: string | null;
  document_name: string | null;
  status: InvoiceStatus;
  is_demo: boolean;
  workspace_id: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceApproval {
  id: string;
  decision: "approved" | "rejected";
  approver_label: string;
  recipient_address: string | null;
  amount: string;
  note: string | null;
  created_at: string;
}

const SELECT = `select i.*, i.amount::text as amount, i.settled_amount::text as settled_amount, to_char(i.due_date, 'YYYY-MM-DD') as due_date,
  s.name as supplier_name, s.reference as supplier_reference
  from invoices i join suppliers s on s.id = i.supplier_id`;

export function outstanding(inv: Pick<Invoice, "amount" | "settled_amount">): bigint {
  const o = BigInt(inv.amount) - BigInt(inv.settled_amount);
  return o > 0n ? o : 0n;
}

export async function listInvoices(q: Queryable, ws: string | null, f: { supplierId?: string; status?: string } = {}): Promise<Invoice[]> {
  const where: string[] = [];
  const p: unknown[] = [];
  if (ws) { p.push(ws); where.push(`i.workspace_id = $${p.length}`); }
  if (f.supplierId) { p.push(f.supplierId); where.push(`i.supplier_id = $${p.length}`); }
  if (f.status) { p.push(f.status); where.push(`i.status = $${p.length}`); }
  return q.query<Invoice>(`${SELECT} ${where.length ? "where " + where.join(" and ") : ""} order by i.created_at desc`, p);
}

export async function getInvoice(q: Queryable, id: string, ws: string | null = null): Promise<Invoice | undefined> {
  if (!z.string().uuid().safeParse(id).success) return undefined;
  return (await q.query<Invoice>(`${SELECT} where i.id = $1 and ($2::uuid is null or i.workspace_id = $2)`, [id, ws]))[0];
}

export async function findInvoiceByReference(q: Queryable, ref: string, ws: string | null): Promise<Invoice | undefined> {
  return (await q.query<Invoice>(`${SELECT} where lower(i.reference) = lower($1) and ($2::uuid is null or i.workspace_id = $2)
    order by i.created_at desc limit 1`, [ref.trim(), ws]))[0];
}

export async function listApprovals(q: Queryable, invoiceId: string): Promise<InvoiceApproval[]> {
  return q.query<InvoiceApproval>(
    `select a.id, a.decision, p.display_name as approver_label, a.recipient_address, a.amount::text as amount, a.note, a.created_at
     from invoice_approvals a join profiles p on p.id = a.approver_id where a.invoice_id = $1 order by a.created_at desc`,
    [invoiceId],
  );
}

/** The approval currently authorising payment (latest, if it was an approval). */
export async function currentApproval(q: Queryable, invoiceId: string) {
  const [a] = await q.query<{ decision: string; wallet_id: string | null; recipient_address: string | null; amount: string }>(
    `select decision, wallet_id, recipient_address, amount::text as amount from invoice_approvals
     where invoice_id = $1 order by created_at desc limit 1`, [invoiceId]);
  return a?.decision === "approved" ? a : undefined;
}

/**
 * Next number in the invoice series for a year: INV-<year>-<NNN>, one past the highest existing
 * INV-<year>-n reference (any width). Demo references (DEMO-…) and free-form ones don't count.
 */
export async function nextInvoiceReference(q: Queryable, ws: string | null, year = new Date().getUTCFullYear()): Promise<string> {
  const prefix = `INV-${year}-`;
  const [r] = await q.query<{ n: number | null }>(
    `select max(substring(reference from $2)::int) as n from invoices where reference ~* $1 and ($3::uuid is null or workspace_id = $3)`,
    [`^INV-${year}-[0-9]{1,9}$`, `^INV-${year}-([0-9]+)$`, ws]);
  return prefix + String((r?.n ?? 0) + 1).padStart(3, "0");
}

export async function createInvoice(db: Db, actor: Actor, raw: unknown, opts: { isDemo?: boolean } = {}): Promise<Invoice> {
  // A blank reference takes the next number in the series (assigned inside the transaction).
  const rawObj = (raw ?? {}) as Record<string, unknown>;
  const auto = typeof rawObj.reference !== "string" || !rawObj.reference.trim();
  const r = invoiceInput.safeParse(auto ? { ...rawObj, reference: "pending" } : raw);
  if (!r.success) throw new DomainError(firstIssue(r.error));
  const input = r.data;
  return db.tx(async (q) => {
    const s = await getSupplier(q, input.supplierId, actor.workspaceId ?? null);
    if (!s) throw new DomainError("Supplier not found.");
    if (auto) input.reference = await nextInvoiceReference(q, s.workspace_id);
    if (s.status !== "active") throw new DomainError(`Supplier ${s.name} is ${s.status}; invoices can't be created.`);
    if ((await q.query(`select 1 from invoices where lower(reference) = lower($1) and workspace_id = $2`, [input.reference, s.workspace_id])).length) {
      throw new DomainError(`Invoice reference ${input.reference} already exists.`);
    }
    const [row] = await q.query<{ id: string }>(
      `insert into invoices (supplier_id, reference, description, amount, token_address, chain_id, due_date, document_name, is_demo, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [s.id, input.reference, input.description ?? null, input.amount, TUSD8_ADDRESS, AEVUM_CHAIN_ID,
        input.dueDate ?? null, input.documentName ?? null, opts.isDemo ?? false, actor.id || null],
    );
    await recordAudit(q, actor, {
      action: "invoice.created", entityType: "invoice", entityId: row!.id,
      summary: `Created invoice ${input.reference} for ${s.name}: ${formatToken(input.amount)}`,
      data: { amount: input.amount.toString(), supplier_id: s.id, due_date: input.dueDate ?? null, is_demo: opts.isDemo ?? false },
    });
    return (await getInvoice(q, row!.id))!;
  });
}

async function load(q: Queryable, id: string, actor: Actor): Promise<Invoice> {
  const inv = await getInvoice(q, id, actor.workspaceId ?? null);
  if (!inv) throw new DomainError("Invoice not found.", "not_found");
  return inv;
}

export async function submitForApproval(db: Db, actor: Actor, id: string) {
  return db.tx(async (q) => {
    const inv = await load(q, id, actor);
    if (inv.status !== "draft") throw new DomainError(`Only draft invoices can be submitted (this one is ${inv.status}).`);
    await q.query(`update invoices set status='awaiting_approval', updated_at=now() where id=$1`, [id]);
    await recordAudit(q, actor, { action: "invoice.submitted", entityType: "invoice", entityId: id, summary: `Submitted ${inv.reference} for approval` });
  });
}

/**
 * Human approval. Rules: approver role; not the invoice's creator (maker-checker); supplier active with an
 * approved wallet. Snapshots the recipient and amount being approved.
 */
export async function approveInvoice(db: Db, actor: Actor, id: string, note?: string) {
  if (!canApprove(actor)) throw new DomainError("Only an approver can approve invoices.", "forbidden");
  return db.tx(async (q) => {
    const inv = await load(q, id, actor);
    if (inv.status !== "awaiting_approval") throw new DomainError(`Invoice is ${inv.status}, not awaiting approval.`);
    if (inv.created_by && inv.created_by === actor.id) {
      throw new DomainError("You created this invoice. A different person must approve it (maker-checker).", "forbidden");
    }
    const s = await getSupplier(q, inv.supplier_id);
    if (s?.status !== "active") throw new DomainError("Supplier is not active.");
    const w = await activeWallet(q, inv.supplier_id);
    if (!w) throw new DomainError("Supplier has no approved wallet. Register one before approving.");
    await q.query(
      `insert into invoice_approvals (invoice_id, decision, approver_id, wallet_id, recipient_address, amount, note)
       values ($1,'approved',$2,$3,$4,$5,$6)`,
      [id, actor.id, w.id, w.address, inv.amount, note?.trim() || null],
    );
    await q.query(`update invoices set status='approved', updated_at=now() where id=$1`, [id]);
    await recordAudit(q, actor, {
      action: "invoice.approved", entityType: "invoice", entityId: id,
      summary: `Approved ${inv.reference}: pay ${formatToken(inv.amount)} to ${w.address}`,
      data: { recipient: w.address, wallet_id: w.id, amount: inv.amount, note: note?.trim() || null },
    });
  });
}

export async function rejectInvoice(db: Db, actor: Actor, id: string, note: string) {
  if (!canApprove(actor)) throw new DomainError("Only an approver can reject invoices.", "forbidden");
  if (!note?.trim()) throw new DomainError("Give a reason for rejecting.");
  return db.tx(async (q) => {
    const inv = await load(q, id, actor);
    if (inv.status !== "awaiting_approval") throw new DomainError(`Invoice is ${inv.status}, not awaiting approval.`);
    await q.query(
      `insert into invoice_approvals (invoice_id, decision, approver_id, amount, note) values ($1,'rejected',$2,$3,$4)`,
      [id, actor.id, inv.amount, note.trim()],
    );
    await q.query(`update invoices set status='draft', updated_at=now() where id=$1`, [id]);
    await recordAudit(q, actor, { action: "invoice.rejected", entityType: "invoice", entityId: id, summary: `Returned ${inv.reference} to draft: ${note.trim()}` });
  });
}

export async function cancelInvoice(db: Db, actor: Actor, id: string, reason: string) {
  if (!reason?.trim()) throw new DomainError("Give a reason for cancelling.");
  return db.tx(async (q) => {
    const inv = await load(q, id, actor);
    if (["paid", "cancelled"].includes(inv.status)) throw new DomainError(`Invoice is already ${inv.status}.`);
    if (BigInt(inv.settled_amount) > 0n) throw new DomainError("Funds have already been received against this invoice. Resolve it through the exception centre instead.");
    const inflight = await q.query(`select 1 from payment_attempts where invoice_id=$1 and status in ('initiated','submitted','confirming')`, [id]);
    if (inflight.length) throw new DomainError("A payment is in progress for this invoice.");
    await q.query(`update invoices set status='cancelled', updated_at=now() where id=$1`, [id]);
    await recordAudit(q, actor, { action: "invoice.cancelled", entityType: "invoice", entityId: id, summary: `Cancelled ${inv.reference}: ${reason.trim()}` });
  });
}
