import Link from "next/link";
import { Badge, Card, DateTime, Money, PageHeader, Stat } from "@/components/ui";
import { db } from "@/lib/database/db";
import { getOverview } from "@/features/overview/service";
import { listAudit } from "@/features/audit/service";

export default async function OverviewPage() {
  const q = await db();
  const [o, recent] = await Promise.all([getOverview(q), listAudit(q, { limit: 12 })]);
  return (
    <>
      <PageHeader title="Overview" subtitle={<>Payables and settlement on QDay Aevum Testnet.{o.demoRecords > 0 && <> Totals include {o.demoRecords} invoice(s) marked <b>Demo</b>.</>}</>} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total payable" value={<Money value={o.payable} />} hint="Outstanding on submitted and approved invoices" />
        <Stat label="Total settled" value={<Money value={o.settled} />} hint="Verified on-chain and reconciled" tone="good" />
        <Stat label="Outstanding invoices" value={o.outstandingInvoices} hint={`${o.awaitingApproval} awaiting approval`} />
        <Stat label="Open exceptions" value={o.openExceptions} tone={o.openExceptions ? "bad" : "default"} hint={<Link className="underline" href="/exceptions">Exception centre</Link>} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Payment states">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt>Awaiting chain confirmation</dt><dd className="tabular-nums font-medium">{o.awaitingConfirmation}</dd></div>
            <div className="flex justify-between"><dt>Failed (reverted on-chain)</dt><dd className="tabular-nums font-medium text-red-700">{o.failedAttempts}</dd></div>
            <div className="flex justify-between"><dt>Unknown (not found on-chain yet)</dt><dd className="tabular-nums font-medium text-amber-700">{o.unknownAttempts}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-zinc-500">Unknown is not failed: SettleDesk only marks a payment failed when the chain receipt says it reverted.</p>
        </Card>
        <Card title="Reconciliation">
          {o.reconciliation.length === 0 ? <p className="text-sm text-zinc-500">No verified transfers reconciled yet.</p> : (
            <ul className="space-y-2 text-sm">
              {o.reconciliation.map((r) => <li key={r.outcome} className="flex justify-between"><Badge status={r.outcome} /><span className="tabular-nums font-medium">{r.n}</span></li>)}
            </ul>
          )}
        </Card>
        <Card title="Recent activity" actions={<Link className="text-xs underline" href="/audit">Audit trail</Link>}>
          {recent.length === 0 ? <p className="text-sm text-zinc-500">No activity recorded yet.</p> : (
            <ul className="space-y-2.5 text-sm">
              {recent.map((a) => <li key={a.id}><div className="text-zinc-800">{a.summary}</div><div className="text-xs text-zinc-500"><DateTime value={a.occurred_at} /> · {a.actor_label}</div></li>)}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
