/**
 * Append-only audit trail. There is deliberately no update or delete function, and the database
 * rejects UPDATE/DELETE on audit_logs with a trigger.
 */
import type { Actor } from "@/lib/actor";
import type { Queryable } from "@/lib/database/driver";

export interface AuditEntry {
  id: string;
  occurred_at: string;
  actor_label: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  data: Record<string, unknown>;
}

export async function recordAudit(
  q: Queryable,
  actor: Actor,
  e: { action: string; entityType: string; entityId?: string | null; summary: string; data?: Record<string, unknown> },
): Promise<void> {
  await q.query(
    `insert into audit_logs (actor_id, actor_label, action, entity_type, entity_id, summary, data)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [actor.id || null, actor.label, e.action, e.entityType, e.entityId ?? null, e.summary, JSON.stringify(e.data ?? {})],
  );
}

export async function listAudit(
  q: Queryable,
  ws: string | null,
  f: { entityType?: string; entityIds?: string[]; limit?: number } = {},
): Promise<AuditEntry[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  // Audit rows are append-only, so the workspace is derived from the entity they describe.
  if (ws) { params.push(ws); where.push(`entity_workspace(entity_type, entity_id) = $${params.length}`); }
  if (f.entityType) { params.push(f.entityType); where.push(`entity_type = $${params.length}`); }
  if (f.entityIds?.length) { params.push(f.entityIds); where.push(`entity_id = any($${params.length})`); }
  params.push(f.limit ?? 200);
  return q.query<AuditEntry>(
    `select id::text, occurred_at, actor_label, action, entity_type, entity_id, summary, data
     from audit_logs ${where.length ? "where " + where.join(" and ") : ""}
     order by id desc limit $${params.length}`,
    params,
  );
}
