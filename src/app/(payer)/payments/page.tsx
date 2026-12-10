import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Addr, Badge, Card, DateTime, DemoTag, Money, PageHeader, Table, Td, TxLink } from "@/components/ui";
import { recheckAttemptAction } from "@/app/actions";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listAttempts } from "@/features/payments/queries";

const RECHECKABLE = ["submitted", "confirming", "not_found"];

export default async function PaymentsPage() {
  const actor = await payerActor();
  const attempts = await listAttempts(await db(), actor.workspaceId ?? null);
  return (
    <>
      <PageHeader eyebrow="Execution" title="Payments" subtitle="Every payment attempt and what Aevum independently confirms about it. Unknown is never shown as failed." />
      <Card>
        <Table head={["Created", "Invoice", "Supplier", "Amount", "From → To", "Transaction", "Chain status", "Reconciliation", ""]} empty="No payment attempts yet. Approve an invoice, then use Review & pay.">
          {attempts.map((a) => (
            <tr key={a.id} className="hover:bg-canvas">
              <Td className="whitespace-nowrap"><DateTime value={a.created_at} /></Td>
              <Td><Link href={`/invoices/${a.invoice_id}`} className="font-medium hover:underline">{a.invoice_reference}</Link>{a.is_demo && <DemoTag />}</Td>
              <Td>{a.supplier_name}</Td>
              <Td><Money value={a.amount} /></Td>
              <Td className="whitespace-nowrap"><Addr value={a.payer_address} demo={a.is_demo} /> → <Addr value={a.recipient_address} demo={a.is_demo} /></Td>
              <Td><TxLink hash={a.tx_hash} demo={a.is_demo} /></Td>
              <Td>
                <Badge status={a.status} />
                {a.last_checked_at && <div className="mt-1 text-xs text-muted">checked <DateTime value={a.last_checked_at} /></div>}
                {a.error && <div className="mt-1 max-w-56 text-xs text-muted">{a.error}</div>}
              </Td>
              <Td>{a.outcome ? a.outcome.split(",").map((o) => <Badge key={o} status={o} />) : <span className="text-faint">—</span>}</Td>
              <Td>
                {a.tx_hash && RECHECKABLE.includes(a.status) && (
                  <ActionForm action={recheckAttemptAction} submit="Re-check" variant="secondary" className="grid gap-1" hidden={{ attemptId: a.id }} />
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      <p className="mt-3 text-xs text-muted">
        Initiated = recorded before the wallet prompt · Submitted = wallet returned a hash (a claim) · Confirming = receipt found, waiting for confirmations ·
        Confirmed / Reverted = receipt status from Aevum · Not found = no trace on-chain after 10 minutes (unknown, re-checkable) · Cancelled = never sent.
      </p>
    </>
  );
}
