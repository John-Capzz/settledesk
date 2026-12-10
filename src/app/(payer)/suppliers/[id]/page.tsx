import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Addr, Badge, Card, DateTime, DemoTag, Field, KV, Money, PageHeader, Table, Td, TxLink } from "@/components/ui";
import { changeWalletAction, registerWalletAction, updateSupplierAction } from "@/app/actions";
import { canApprove } from "@/lib/actor";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { getSupplier, listWallets } from "@/features/suppliers/service";
import { listInvoices, outstanding } from "@/features/invoices/service";
import { listAttempts } from "@/features/payments/queries";
import { listAudit } from "@/features/audit/service";
import { InviteSupplier } from "@/components/InviteSupplier";

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await db();
  const actor = await currentActor();
  const s = await getSupplier(q, id, actor.workspaceId ?? null);
  if (!s) notFound();
  const [wallets, invoices, attempts, audit] = await Promise.all([
    listWallets(q, id), listInvoices(q, s.workspace_id, { supplierId: id }), listAttempts(q, s.workspace_id, { supplierId: id }), listAudit(q, null, { entityIds: [id] }),
  ]);
  const active = wallets.find((w) => w.status === "active");
  const owed = invoices.filter((i) => !["cancelled", "draft"].includes(i.status)).reduce((a, i) => a + outstanding(i), 0n);

  return (
    <>
      <PageHeader title={s.name} subtitle={<>{s.reference} · {s.country} {s.is_demo && <DemoTag />}</>} actions={<Badge status={s.status} />} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Approved payment destination">
          {active ? (
            <KV items={[
              ["Wallet", <Addr key="a" value={active.address} full demo={s.is_demo} />],
              ["Network", `${active.network} (chain ${active.chain_id})`],
              ["Approved by", active.approved_by_label ?? "—"],
              ["Since", <DateTime key="d" value={active.created_at} />],
              ["Note", active.approval_note ?? "—"],
            ]} />
          ) : (
            <p className="text-sm text-warn">No approved wallet. Invoices for this supplier can&apos;t be approved for payment.</p>
          )}
          <p className="mt-4 text-xs text-muted">An approved wallet is a payment destination, not proof of the supplier&apos;s legal identity.</p>
          <div className="mt-5 border-t border-line pt-4">
            {!active ? (
              <ActionForm action={registerWalletAction} submit="Register wallet" hidden={{ supplierId: id }}>
                <Field label="Aevum wallet address" name="address" placeholder="0x…" required />
                <Field label="How was this wallet confirmed?" name="note" />
              </ActionForm>
            ) : canApprove(actor) ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-text">Change approved wallet…</summary>
                <div className="mt-3 rounded-md border border-warn/20 bg-warn-tint p-3 text-xs text-warn">
                  Wallet changes are a common fraud vector. Confirm the change with the supplier through a known contact channel.
                  Approved-but-unpaid invoices will need re-approval.
                </div>
                <div className="mt-3">
                  <ActionForm action={changeWalletAction} submit="Change wallet" variant="danger" hidden={{ supplierId: id }}>
                    <Field label="New Aevum wallet address" name="address" placeholder="0x…" required />
                    <Field label="Reason and verification" name="reason" required placeholder="Supplier letter dated …, confirmed by phone with …" />
                  </ActionForm>
                </div>
              </details>
            ) : (
              <p className="text-xs text-muted">Only an approver can change the approved wallet. In the demo, open your name (top right) and switch to Daniel.</p>
            )}
          </div>
        </Card>

        <Card title="Business details">
          <ActionForm action={updateSupplierAction} submit="Save details" variant="secondary" hidden={{ id }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Business name" name="name" defaultValue={s.name} required />
              <Field label="Country" name="country" defaultValue={s.country} required />
              <Field label="Contact name" name="contactName" defaultValue={s.contact_name ?? ""} />
              <Field label="Contact email" name="contactEmail" defaultValue={s.contact_email ?? ""} />
            </div>
          </ActionForm>
          <div className="mt-4 text-xs text-muted">Registered <DateTime value={s.created_at} dateOnly /> · Outstanding <Money value={owed} /></div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6">
        <Card title="Invoices" actions={<Link href={`/invoices/new?supplier=${id}`} className="text-sm underline">New invoice</Link>}>
          <Table head={["Reference", "Amount", "Settled", "Due", "Status"]}>
            {invoices.map((i) => (
              <tr key={i.id}>
                <Td><Link className="font-medium hover:underline" href={`/invoices/${i.id}`}>{i.reference}</Link>{i.is_demo && <DemoTag />}</Td>
                <Td><Money value={i.amount} /></Td>
                <Td><Money value={i.settled_amount} /></Td>
                <Td>{i.due_date ?? "—"}</Td>
                <Td><Badge status={i.status} /></Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card title="Payment history">
          <Table head={["When", "Invoice", "Amount", "To", "Transaction", "Status"]} empty="No payments yet.">
            {attempts.map((a) => (
              <tr key={a.id}>
                <Td><DateTime value={a.created_at} /></Td>
                <Td><Link className="hover:underline" href={`/invoices/${a.invoice_id}`}>{a.invoice_reference}</Link>{a.is_demo && <DemoTag />}</Td>
                <Td><Money value={a.amount} /></Td>
                <Td><Addr value={a.recipient_address} demo={a.is_demo} /></Td>
                <Td><TxLink hash={a.tx_hash} demo={a.is_demo} /></Td>
                <Td><Badge status={a.status} />{a.outcome && <span className="ml-1"><Badge status={a.outcome} /></span>}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card title="Wallet history">
          <Table head={["Address", "Status", "Approved by", "Registered", "Revoked", "Note / reason"]}>
            {wallets.map((w) => (
              <tr key={w.id}>
                <Td><Addr value={w.address} demo={s.is_demo} /></Td>
                <Td><Badge status={w.status} /></Td>
                <Td>{w.approved_by_label ?? "—"}</Td>
                <Td><DateTime value={w.created_at} /></Td>
                <Td><DateTime value={w.revoked_at} /></Td>
                <Td className="text-muted">{w.revoke_reason ?? w.approval_note ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card title="Audit history">
          <ul className="space-y-2 text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex gap-3"><span className="w-36 shrink-0 text-muted"><DateTime value={a.occurred_at} /></span><span>{a.summary} <span className="text-muted">by {a.actor_label}</span></span></li>
            ))}
          </ul>
        </Card>
      </div>
      <Card className="mt-6" title="Supplier portal" description="Give this supplier a read-only view of their invoices and the payments they've received, with chain evidence. They sign up through a one-time invite link.">
        {s.is_demo ? <p className="text-sm text-muted">Not available for demo suppliers.</p> : <InviteSupplier supplierId={s.id} />}
      </Card>
    </>
  );
}
