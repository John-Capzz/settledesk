/** Role-specific work queues for the dashboard. Read-only queries over application records. */
import type { Actor } from "@/lib/actor";
import type { Queryable } from "@/lib/database/driver";

export interface QueueItem {
  id: string;
  reference: string;
  supplier_name: string;
  amount: string;
  settled_amount: string;
  status: string;
  is_demo: boolean;
  mine: boolean;
}

export interface QueueGroup {
  key: string;
  title: string;
  hint: string;
  cta: string;
  items: QueueItem[];
}

const SELECT = `select i.id, i.reference, s.name as supplier_name, i.amount::text, i.settled_amount::text, i.status, i.is_demo,
  coalesce(i.created_by = $1, false) as mine
  from invoices i join suppliers s on s.id = i.supplier_id`;

export async function workQueue(q: Queryable, actor: Actor): Promise<QueueGroup[]> {
  const me = actor.id || null;
  const ws = actor.workspaceId ?? null;
  const rows = (where: string) => q.query<QueueItem>(`${SELECT} where ($2::uuid is null or i.workspace_id = $2) and ${where} order by i.is_demo, i.updated_at desc limit 8`, [me, ws]);

  if (actor.role === "approver" || actor.role === "admin") {
    const [toApprove, ownWaiting] = await Promise.all([
      rows(`i.status = 'awaiting_approval' and i.created_by is distinct from $1`),
      rows(`i.status = 'awaiting_approval' and i.created_by = $1`),
    ]);
    return [
      { key: "approve", title: "Waiting for your approval", hint: "Prepared by someone else. Check the amount and the supplier's wallet, then approve or return it.", cta: "Review", items: toApprove },
      { key: "own", title: "Your invoices waiting for another approver", hint: "You created these, so maker-checker needs a different approver.", cta: "View", items: ownWaiting },
    ];
  }

  const [drafts, toPay, verifying] = await Promise.all([
    rows(`i.status = 'draft'`),
    rows(`i.status in ('approved','partially_paid')`),
    rows(`i.status = 'awaiting_payment'`),
  ]);
  return [
    { key: "pay", title: "Approved and ready to pay", hint: "Pay from your wallet in tUSD8. SettleDesk verifies the transfer on Aevum.", cta: "Pay", items: toPay },
    { key: "drafts", title: "Drafts to submit", hint: "Check the details and submit them for approval.", cta: "Open", items: drafts },
    { key: "verifying", title: "Being verified on Aevum", hint: "Payment sent. Waiting for chain confirmation.", cta: "View", items: verifying },
  ];
}
