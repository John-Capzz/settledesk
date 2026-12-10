/**
 * Exceptions. Created by reconciliation / verification from evidence; worked by humans.
 * openException is idempotent on dedupe_key: the same evidence never opens two exceptions.
 */
import type { Actor } from "@/lib/actor";
import type { Queryable } from "@/lib/database/driver";
import { recordAudit } from "@/features/audit/service";
import { z } from "zod";
import { canApprove } from "@/lib/actor";
import type { Db } from "@/lib/database/driver";
import { DomainError } from "@/lib/errors";
import { BLOCKING_EXCEPTIONS, type ExceptionDraft, type ExceptionType } from "@/features/reconciliation/engine";
import { recomputeInvoiceStatus } from "@/features/reconciliation/service";

export interface ExceptionLinks {
  invoiceId?: string | null;
  supplierId?: string | null;
  paymentAttemptId?: string | null;
  verifiedTransferId?: string | null;
  reconciliationResultId?: string | null;
}

export async function openException(
  q: Queryable, actor: Actor, draft: ExceptionDraft, links: ExceptionLinks, evidence: Record<string, unknown>,
  dedupeKey: string, opts: { isDemo?: boolean } = {},
): Promise<{ id: string; reference: string; created: boolean }> {
  const inserted = await q.query<{ id: string; reference: string }>(
    `insert into exceptions (type, severity, title, description, recommended_action, evidence, dedupe_key, is_demo,
        invoice_id, supplier_id, payment_attempt_id, verified_transfer_id, reconciliation_result_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     on conflict (dedupe_key) do nothing returning id, reference`,
    [draft.type, draft.severity, draft.title, draft.description, draft.recommendedAction, JSON.stringify(evidence), dedupeKey,
      opts.isDemo ?? false, links.invoiceId ?? null, links.supplierId ?? null, links.paymentAttemptId ?? null,
      links.verifiedTransferId ?? null, links.reconciliationResultId ?? null],
  );
  if (inserted[0]) {
    await recordAudit(q, actor, {
      action: "exception.created", entityType: "exception", entityId: inserted[0].id,
      summary: `${inserted[0].reference} opened: ${draft.title}`,
      data: { type: draft.type, severity: draft.severity, dedupe_key: dedupeKey, invoice_id: links.invoiceId ?? null },
    });
    return { ...inserted[0], created: true };
  }
  const [existing] = await q.query<{ id: string; reference: string }>(`select id, reference from exceptions where dedupe_key = $1`, [dedupeKey]);
  return { ...existing!, created: false };
}

/** System closes an exception whose cause disappeared (e.g. a "missing" tx later confirmed). Recorded, never silent. */
export async function systemResolve(q: Queryable, actor: Actor, dedupeKey: string, note: string) {
  const rows = await q.query<{ id: string; reference: string; status: string }>(
    `select id, reference, status from exceptions where dedupe_key = $1 and status in ('open','investigating','awaiting_action')`, [dedupeKey]);
  for (const e of rows) {
    await q.query(`update exceptions set status='resolved', resolution_notes=coalesce(resolution_notes || E'\\n', '') || $2, updated_at=now() where id=$1`, [e.id, note]);
    await q.query(`insert into exception_notes (exception_id, author_id, body, status_from, status_to) values ($1,$2,$3,$4,'resolved')`,
      [e.id, actor.id || null, note, e.status]);
    await recordAudit(q, actor, { action: "exception.resolved", entityType: "exception", entityId: e.id, summary: `${e.reference} resolved by system: ${note}` });
  }
}

// ── Exception centre: read + human workflow ────────────────────────────────

export type ExceptionStatus = "open" | "investigating" | "awaiting_action" | "resolved" | "closed";

export interface ExceptionRow {
  id: string;
  reference: string;
  type: ExceptionType;
  severity: "low" | "medium" | "high" | "critical";
  status: ExceptionStatus;
  title: string;
  description: string;
  recommended_action: string;
  resolution_notes: string | null;
  evidence: Record<string, unknown>;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  invoice_id: string | null;
  invoice_reference: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  payment_attempt_id: string | null;
  verified_transfer_id: string | null;
  reconciliation_result_id: string | null;
}

export interface ExceptionNote {
  id: string;
  author_label: string | null;
  body: string;
  status_from: string | null;
  status_to: string | null;
  created_at: string;
}

const SELECT_EXC = `select e.*, i.reference as invoice_reference, s.name as supplier_name
  from exceptions e left join invoices i on i.id = e.invoice_id left join suppliers s on s.id = e.supplier_id`;

const SEVERITY_ORDER = `case e.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end`;

export async function listExceptions(q: Queryable, ws: string | null, f: { status?: string; open?: boolean; invoiceId?: string } = {}): Promise<ExceptionRow[]> {
  const where: string[] = [];
  const p: unknown[] = [];
  if (ws) { p.push(ws); where.push(`e.workspace_id = $${p.length}`); }
  if (f.open) where.push(`e.status in ('open','investigating','awaiting_action')`);
  if (f.status) { p.push(f.status); where.push(`e.status = $${p.length}`); }
  if (f.invoiceId) { p.push(f.invoiceId); where.push(`e.invoice_id = $${p.length}`); }
  return q.query<ExceptionRow>(`${SELECT_EXC} ${where.length ? "where " + where.join(" and ") : ""}
    order by (e.status in ('resolved','closed')), ${SEVERITY_ORDER}, e.created_at desc`, p);
}

export async function getException(q: Queryable, idOrRef: string, ws: string | null = null): Promise<ExceptionRow | undefined> {
  const byId = z.string().uuid().safeParse(idOrRef).success;
  return (await q.query<ExceptionRow>(`${SELECT_EXC} where ${byId ? "e.id = $1" : "upper(e.reference) = upper($1)"}
    and ($2::uuid is null or e.workspace_id = $2)`, [idOrRef, ws]))[0];
}

export async function listNotes(q: Queryable, exceptionId: string): Promise<ExceptionNote[]> {
  return q.query<ExceptionNote>(
    `select n.id, coalesce(p.display_name, 'SettleDesk system') as author_label, n.body, n.status_from, n.status_to, n.created_at
     from exception_notes n left join profiles p on p.id = n.author_id where n.exception_id = $1 order by n.created_at`, [exceptionId]);
}

export const TRANSITIONS: Record<ExceptionStatus, ExceptionStatus[]> = {
  open: ["investigating", "awaiting_action", "resolved"],
  investigating: ["awaiting_action", "resolved"],
  awaiting_action: ["investigating", "resolved"],
  resolved: ["closed", "investigating"],
  closed: [],
};

/**
 * Human status change. Resolving / closing an exception that blocks "paid" (overpayment, duplicate,
 * wrong recipient, unmatched) is a consequential decision: approver only, with a written resolution.
 * Resolution never moves funds and never edits verified evidence; it records a human decision.
 */
export async function changeExceptionStatus(db: Db, actor: Actor, id: string, to: ExceptionStatus, note: string) {
  const body = note?.trim() ?? "";
  return db.tx(async (q) => {
    const [e] = await q.query<{ id: string; reference: string; status: ExceptionStatus; type: ExceptionType; invoice_id: string | null }>(
      `select id, reference, status, type, invoice_id from exceptions where id = $1 and ($2::uuid is null or workspace_id = $2) for update`,
      [id, actor.workspaceId ?? null]);
    if (!e) throw new DomainError("Exception not found.", "not_found");
    if (!TRANSITIONS[e.status].includes(to)) throw new DomainError(`Can't move ${e.reference} from ${e.status.replace(/_/g, " ")} to ${to.replace(/_/g, " ")}.`);
    const finalising = to === "resolved" || to === "closed";
    if (finalising && body.length < 10) throw new DomainError("Write a resolution note (at least 10 characters) explaining what was decided.");
    if (!finalising && body.length < 3) throw new DomainError("Add a short note explaining the change.");
    if (finalising && BLOCKING_EXCEPTIONS.includes(e.type) && !canApprove(actor)) {
      throw new DomainError("Only an approver can resolve this type of exception, because it affects whether the invoice counts as paid.", "forbidden");
    }
    await q.query(
      `update exceptions set status = $2, updated_at = now(),
         resolution_notes = case when $3 then coalesce(resolution_notes || E'\\n', '') || $4 else resolution_notes end
       where id = $1`, [id, to, finalising, `${actor.label}: ${body}`]);
    await q.query(`insert into exception_notes (exception_id, author_id, body, status_from, status_to) values ($1,$2,$3,$4,$5)`,
      [id, actor.id || null, body, e.status, to]);
    await recordAudit(q, actor, {
      action: "exception.status_changed", entityType: "exception", entityId: id,
      summary: `${e.reference}: ${e.status} → ${to}. ${body.slice(0, 160)}`, data: { from: e.status, to, note: body },
    });
    if (e.invoice_id) await recomputeInvoiceStatus(q, actor, e.invoice_id);
  });
}

export async function addExceptionNote(db: Db, actor: Actor, id: string, note: string) {
  const body = note?.trim() ?? "";
  if (body.length < 3) throw new DomainError("Note is empty.");
  return db.tx(async (q) => {
    const [e] = await q.query<{ reference: string }>(`select reference from exceptions where id = $1 and ($2::uuid is null or workspace_id = $2)`, [id, actor.workspaceId ?? null]);
    if (!e) throw new DomainError("Exception not found.", "not_found");
    await q.query(`insert into exception_notes (exception_id, author_id, body) values ($1,$2,$3)`, [id, actor.id || null, body]);
    await q.query(`update exceptions set updated_at = now() where id = $1`, [id]);
    await recordAudit(q, actor, { action: "exception.note_added", entityType: "exception", entityId: id, summary: `Note on ${e.reference}: ${body.slice(0, 160)}` });
  });
}
