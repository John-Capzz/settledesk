import type { Metadata } from "next";
import { Addr, Badge, Card, DateTime, Money, PageHeader, Stat, Table, Td, TxLink } from "@/components/ui";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { getSupplier, listWallets } from "@/features/suppliers/service";
import { listInvoices, outstanding } from "@/features/invoices/service";
import { listAttempts } from "@/features/payments/queries";

export const metadata: Metadata = { title: "My invoices" };

/** Supplier's read-only view: their invoices (not drafts) and the payments sent to them. */
export default async function SupplierPortal() {
  const actor = await currentActor();
  const q = await db();
  const supplierId = actor.supplierId!;
  const [s, wallets, all, attempts] = await Promise.all([
    getSupplier(q, supplierId, actor.workspaceId ?? null), listWallets(q, supplierId), listInvoices(q, actor.workspaceId ?? null, { supplierId }), listAttempts(q, actor.workspaceId ?? null, { supplierId }),
  ]);
  const invoices = all.filter((i) => i.status !== "draft");
  const wallet = wallets.find((w) => w.status === "active");
  const owed = invoices.filter((i) => i.status !== "cancelled").reduce((a, i) => a + outstanding(i), 0n);
  const received = invoices.reduce((a, i) => a + BigInt(i.settled_amount), 0n);
  const payments = attempts.filter((a) => a.tx_hash);

  return (
    <>
      <PageHeader eyebrow="Supplier view · read-only" title={s?.name ?? "Your invoices"}
        subtitle={<>Invoices your customer has raised for you, and the tUSD8 payments sent to your approved wallet on QDay Aevum Testnet.</>} />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Still owed to you" value={<Money value={owed} />} hint="Submitted or approved, not yet settled" />
        <Stat label="Received, verified" value={<Money value={received} />} hint="Confirmed on Aevum and reconciled" tone="good" />
        <Stat label="Approved wallet" value={wallet ? <Addr value={wallet.address} /> : "None"} hint="Payments go only to this address" />
      </div>

      <Card title="Invoices" padded={false} className="mb-6">
        <Table head={["Invoice", "Due", "Amount", "Received", "Outstanding", "Status"]} empty={invoices.length ? undefined : "No invoices yet."}>
          {invoices.map((i) => (
            <tr key={i.id}>
              <Td><span className="font-mono text-[12.5px] font-medium">{i.reference}</span></Td>
              <Td>{i.due_date ?? "—"}</Td>
              <Td><Money value={i.amount} /></Td>
              <Td className="text-pos"><Money value={i.settled_amount} /></Td>
              <Td><Money value={outstanding(i)} /></Td>
              <Td><Badge status={i.status} /></Td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title="Payments to you" description="Each transaction is checked on Aevum by SettleDesk before it counts. Click a hash to see it on the explorer." padded={false}>
        <Table head={["When", "Invoice", "Amount", "Transaction", "Status"]} empty={payments.length ? undefined : "No payments yet."}>
          {payments.map((a) => (
            <tr key={a.id}>
              <Td className="whitespace-nowrap"><DateTime value={a.created_at} /></Td>
              <Td><span className="font-mono text-[12.5px]">{a.invoice_reference}</span></Td>
              <Td><Money value={a.amount} /></Td>
              <Td><TxLink hash={a.tx_hash} demo={a.is_demo} /></Td>
              <Td><Badge status={a.status} /></Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
