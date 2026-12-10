import Link from "next/link";
import { Addr, Badge, Card, DateTime, DemoTag, Money, PageHeader, Stat, Table, Td, TxLink } from "@/components/ui";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listReconciliation } from "@/features/reconciliation/queries";

export default async function ReconciliationPage() {
  const q = await db();
  const actor = await payerActor();
  const rows = await listReconciliation(q, actor.workspaceId ?? null);
  const count = (o: string) => rows.filter((r) => r.outcome === o).length;
  return (
    <>
      <PageHeader eyebrow="Matching" title="Reconciliation" subtitle="Verified on-chain transfers matched against invoices by deterministic rules: chain, token, recipient, amount, prior settlement." />
      <div className="mb-6 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="Exact" value={count("exact")} tone="good" />
        <Stat label="Partial" value={count("partial")} tone={count("partial") ? "warn" : "default"} />
        <Stat label="Overpayment" value={count("overpayment")} tone={count("overpayment") ? "bad" : "default"} />
        <Stat label="Duplicate" value={count("duplicate")} tone={count("duplicate") ? "bad" : "default"} />
        <Stat label="Wrong recipient / token" value={count("wrong_recipient") + count("wrong_token")} tone={count("wrong_recipient") + count("wrong_token") ? "bad" : "default"} />
        <Stat label="Unmatched / reverted" value={count("unmatched") + count("reverted")} />
      </div>
      <Card>
        <Table head={["When", "Outcome", "Invoice", "Evidence", "Received", "Applied", "Excess", "Explanation"]} empty="Nothing reconciled yet.">
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap"><DateTime value={r.created_at} /></Td>
              <Td><Badge status={r.outcome} />{r.is_demo && <DemoTag />}</Td>
              <Td className="whitespace-nowrap">{r.invoice_id ? <Link className="hover:underline" href={`/invoices/${r.invoice_id}`}>{r.invoice_reference}</Link> : <span className="text-muted">Unassigned</span>}</Td>
              <Td className="whitespace-nowrap text-xs">
                <TxLink hash={r.tx_hash} demo={r.is_demo} />{r.log_index !== null && <span className="text-muted"> · log {r.log_index}</span>}
                {r.from_address && <div className="mt-0.5"><Addr value={r.from_address} demo={r.is_demo} /> → <Addr value={r.to_address} demo={r.is_demo} /></div>}
                {r.block_number && <div className="text-muted">block {r.block_number} · {r.source}</div>}
              </Td>
              <Td><Money value={r.received_amount} /></Td>
              <Td><Money value={r.applied_amount} /></Td>
              <Td>{BigInt(r.excess_amount) > 0n ? <Money value={r.excess_amount} className="text-neg" /> : "—"}</Td>
              <Td className="max-w-md text-text">{r.explanation}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
