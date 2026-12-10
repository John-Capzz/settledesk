import Link from "next/link";
import { Addr, Badge, ButtonLink, Card, DemoTag, Money, PageHeader, Table, Td } from "@/components/ui";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listSuppliers } from "@/features/suppliers/service";

export default async function SuppliersPage() {
  const actor = await payerActor();
  const suppliers = await listSuppliers(await db(), actor.workspaceId ?? null);
  return (
    <>
      <PageHeader eyebrow="Counterparties" title="Suppliers" subtitle="Who you pay, and the one approved Aevum wallet each payment may go to."
        actions={<ButtonLink href="/suppliers/new">New supplier</ButtonLink>} />
      <Card>
        <Table head={["Supplier", "Country", "Approved wallet", "Open invoices", "Outstanding", "Settled", "Status"]}
          empty={<>No suppliers yet. <Link className="underline" href="/suppliers/new">Register the first one</Link>.</>}>
          {suppliers.map((s) => (
            <tr key={s.id} className="hover:bg-canvas">
              <Td>
                <Link href={`/suppliers/${s.id}`} className="font-medium text-text hover:underline">{s.name}</Link>
                {s.is_demo && <DemoTag />}
                <div className="text-xs text-muted">{s.reference}</div>
              </Td>
              <Td>{s.country}</Td>
              <Td>{s.wallet_address ? <Addr value={s.wallet_address} demo={s.is_demo} /> : <span className="text-warn">Not registered</span>}</Td>
              <Td className="tabular-nums">{s.open_invoices}</Td>
              <Td><Money value={s.outstanding} /></Td>
              <Td><Money value={s.settled} /></Td>
              <Td><Badge status={s.status} /></Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
