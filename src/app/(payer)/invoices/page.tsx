import Link from "next/link";
import { Badge, ButtonLink, Card, DemoTag, humanize, Money, PageHeader, Table, Td } from "@/components/ui";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listInvoices, outstanding } from "@/features/invoices/service";

const FILTERS = ["", "draft", "awaiting_approval", "approved", "awaiting_payment", "partially_paid", "paid", "exception", "cancelled"];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const actor = await payerActor();
  const invoices = await listInvoices(await db(), actor.workspaceId ?? null, { status: FILTERS.includes(status ?? "") ? status || undefined : undefined });
  return (
    <>
      <PageHeader eyebrow="Payables" title="Invoices" subtitle="What you owe. An invoice only becomes Paid when a payment is verified on Aevum and reconciled. Nobody can mark it paid by hand."
        actions={<ButtonLink href="/invoices/new">New invoice</ButtonLink>} />
      <div className="mb-4 flex flex-wrap gap-1.5 text-sm">
        {FILTERS.map((f) => (
          <Link key={f || "all"} href={f ? `/invoices?status=${f}` : "/invoices"}
            className={`rounded-full px-3 py-1 ${(status ?? "") === f ? "bg-ink text-white" : "bg-white text-text ring-1 ring-line hover:bg-canvas"}`}>
            {f ? humanize(f) : "All"}
          </Link>
        ))}
      </div>
      <Card>
        <Table head={["Invoice", "Supplier", "Amount", "Outstanding", "Due", "Status"]} empty="No invoices match.">
          {invoices.map((i) => (
            <tr key={i.id} className="hover:bg-canvas">
              <Td><Link className="font-medium hover:underline" href={`/invoices/${i.id}`}>{i.reference}</Link>{i.is_demo && <DemoTag />}</Td>
              <Td><Link className="hover:underline" href={`/suppliers/${i.supplier_id}`}>{i.supplier_name}</Link></Td>
              <Td><Money value={i.amount} /></Td>
              <Td>{i.status === "cancelled" ? "—" : <Money value={outstanding(i)} />}</Td>
              <Td className="tabular-nums">{i.due_date ?? "—"}</Td>
              <Td><Badge status={i.status} /></Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
