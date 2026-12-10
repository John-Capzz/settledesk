/**
 * Exceptions. Created by reconciliation / verification from evidence; worked by humans.
 * openException is idempotent on dedupe_key: the same evidence never opens two exceptions.
 */
import type { Actor } from "@/lib/actor";
import type { Queryable } from "@/lib/database/driver";
import { recordAudit } from "@/features/audit/service";
import type { ExceptionDraft } from "@/features/reconciliation/engine";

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
