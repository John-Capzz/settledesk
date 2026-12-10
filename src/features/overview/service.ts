/** Dashboard figures. Every number is a query over application records; nothing is synthesised. */
import type { Queryable } from "@/lib/database/driver";

export interface Overview {
  payable: string;
  settled: string;
  outstandingInvoices: number;
  awaitingApproval: number;
  awaitingConfirmation: number;
  failedAttempts: number;
  unknownAttempts: number;
  reconciliation: { outcome: string; n: number }[];
  openExceptions: number;
  demoRecords: number;
}

export async function getOverview(q: Queryable, ws: string | null): Promise<Overview> {
  const W = `($1::uuid is null or workspace_id = $1)`;
  const [inv] = await q.query<{ payable: string; settled: string; open: number; awaiting: number; demo: number }>(`
    select coalesce(sum(greatest(amount - settled_amount, 0)) filter (where status not in ('draft','cancelled')), 0)::text as payable,
           coalesce(sum(settled_amount), 0)::text as settled,
           count(*) filter (where status not in ('paid','cancelled','draft'))::int as open,
           count(*) filter (where status = 'awaiting_approval')::int as awaiting,
           count(*) filter (where is_demo)::int as demo
    from invoices where ${W}`, [ws]);
  const [pay] = await q.query<{ confirming: number; failed: number; unknown: number }>(`
    select count(*) filter (where status in ('submitted','confirming'))::int as confirming,
           count(*) filter (where status = 'reverted')::int as failed,
           count(*) filter (where status = 'not_found')::int as unknown
    from payment_attempts where ${W}`, [ws]);
  const reconciliation = await q.query<{ outcome: string; n: number }>(
    `select outcome, count(*)::int as n from reconciliation_results where ${W} group by outcome order by n desc`, [ws]);
  const [exc] = await q.query<{ n: number }>(
    `select count(*)::int as n from exceptions where ${W} and status in ('open','investigating','awaiting_action')`, [ws]);
  return {
    payable: inv!.payable, settled: inv!.settled, outstandingInvoices: inv!.open, awaitingApproval: inv!.awaiting,
    awaitingConfirmation: pay!.confirming, failedAttempts: pay!.failed, unknownAttempts: pay!.unknown,
    reconciliation, openExceptions: exc!.n, demoRecords: inv!.demo,
  };
}
