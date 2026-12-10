import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Addr, Badge, ButtonLink, Card, DateTime, DemoTag, Field, KV, Money, PageHeader, Table, Td, TxLink } from "@/components/ui";
import { approveInvoiceAction, cancelInvoiceAction, rejectInvoiceAction, submitInvoiceAction } from "@/app/actions";
import { canApprove } from "@/lib/actor";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { currentApproval, getInvoice, listApprovals, outstanding } from "@/features/invoices/service";
import { activeWallet } from "@/features/suppliers/service";
import { listAttempts } from "@/features/payments/queries";
import { listAudit } from "@/features/audit/service";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await db();
  const inv = await getInvoice(q, id);
  if (!inv) notFound();
  const actor = await currentActor();
  const [approvals, approval, wallet, attempts, audit] = await Promise.all([
    listApprovals(q, id), currentApproval(q, id), activeWallet(q, inv.supplier_id), listAttempts(q, { invoiceId: id }), listAudit(q, { entityIds: [id] }),
  ]);
  const owed = outstanding(inv);
  const payable = ["approved", "partially_paid"].includes(inv.status) && owed > 0n;

  return (
    <>
      <PageHeader
        title={`Invoice ${inv.reference}`}
        subtitle={<><Link className="hover:underline" href={`/suppliers/${inv.supplier_id}`}>{inv.supplier_name}</Link> · {inv.supplier_reference} {inv.is_demo && <DemoTag />}</>}
        actions={<Badge status={inv.status} />}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Obligation" className="lg:col-span-2">
          <div className="mb-5 grid grid-cols-3 gap-4">
            <div><div className="text-xs uppercase tracking-wide text-zinc-500">Amount</div><div className="mt-1 text-lg font-semibold"><Money value={inv.amount} /></div></div>
            <div><div className="text-xs uppercase tracking-wide text-zinc-500">Verified settled</div><div className="mt-1 text-lg font-semibold text-emerald-700"><Money value={inv.settled_amount} /></div></div>
            <div><div className="text-xs uppercase tracking-wide text-zinc-500">Outstanding</div><div className="mt-1 text-lg font-semibold"><Money value={owed} /></div></div>
          </div>
          <KV items={[
            ["Due date", inv.due_date ?? "—"],
            ["Description", inv.description ?? "—"],
            ["Supporting document", inv.document_name ?? "—"],
            ["Token", <span key="t">tUSD8 · <Addr value={inv.token_address} /></span>],
            ["Network", `QDay Aevum Testnet (chain ${inv.chain_id})`],
            ["Approved recipient", approval ? <Addr key="r" value={approval.recipient_address} full /> : <span className="text-zinc-500">Not approved yet</span>],
            ["Supplier's current wallet", wallet ? <Addr key="w" value={wallet.address} full /> : <span className="text-amber-700">None registered</span>],
          ]} />
        </Card>

        <Card title="Next step">
          {inv.status === "draft" && (
            <div className="space-y-4">
              <p className="text-sm text-zinc-600">Draft. Submit it when the details are checked.</p>
              <ActionForm action={submitInvoiceAction} submit="Submit for approval" hidden={{ id }} />
            </div>
          )}
          {inv.status === "awaiting_approval" && (canApprove(actor) ? (
            <div className="space-y-5">
              <div className="rounded-md bg-zinc-50 p-3 text-sm">
                You are approving payment of <b><Money value={inv.amount} /></b> to{" "}
                {wallet ? <Addr value={wallet.address} full /> : <b className="text-red-700">no wallet</b>}.
              </div>
              <ActionForm action={approveInvoiceAction} submit="Approve payment" hidden={{ id }}>
                <Field label="Approval note" name="note" placeholder="Matches PO and goods receipt" />
              </ActionForm>
              <details>
                <summary className="cursor-pointer text-sm text-zinc-600">Reject…</summary>
                <div className="mt-2"><ActionForm action={rejectInvoiceAction} submit="Return to draft" variant="secondary" hidden={{ id }}>
                  <Field label="Reason" name="note" required />
                </ActionForm></div>
              </details>
            </div>
          ) : (
            <p className="text-sm text-zinc-600">Waiting for an approver. Switch to the approver identity in the sidebar to review it.</p>
          ))}
          {payable && (
            <div className="space-y-3">
              <p className="text-sm text-zinc-600">Approved. Pay <b><Money value={owed} /></b> from a connected wallet.</p>
              <ButtonLink href={`/invoices/${id}/pay`}>Review &amp; pay</ButtonLink>
            </div>
          )}
          {inv.status === "awaiting_payment" && <p className="text-sm text-zinc-600">A payment was submitted. SettleDesk is verifying it on Aevum.</p>}
          {inv.status === "paid" && <p className="text-sm text-emerald-700">Settled. Verified on-chain and reconciled.</p>}
          {inv.status === "exception" && <p className="text-sm text-red-700">A payment exception needs review. <Link className="underline" href="/exceptions">Exception centre</Link></p>}
          {inv.status === "cancelled" && <p className="text-sm text-zinc-500">Cancelled.</p>}
          {!["paid", "cancelled"].includes(inv.status) && BigInt(inv.settled_amount) === 0n && (
            <details className="mt-6 border-t border-zinc-100 pt-4">
              <summary className="cursor-pointer text-xs text-zinc-500">Cancel invoice…</summary>
              <div className="mt-2"><ActionForm action={cancelInvoiceAction} submit="Cancel invoice" variant="danger" hidden={{ id }}>
                <Field label="Reason" name="reason" required />
              </ActionForm></div>
            </details>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6">
        <Card title="Payments">
          <Table head={["When", "Amount", "From", "To", "Transaction", "Status"]} empty="No payment attempts.">
            {attempts.map((a) => (
              <tr key={a.id}>
                <Td><DateTime value={a.created_at} /></Td>
                <Td><Money value={a.amount} /></Td>
                <Td><Addr value={a.payer_address} /></Td>
                <Td><Addr value={a.recipient_address} /></Td>
                <Td><TxLink hash={a.tx_hash} /></Td>
                <Td><Badge status={a.status} />{a.outcome && <span className="ml-1"><Badge status={a.outcome} /></span>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Approvals">
          <Table head={["When", "Decision", "By", "Recipient", "Amount", "Note"]} empty="No approval decisions yet.">
            {approvals.map((a) => (
              <tr key={a.id}>
                <Td><DateTime value={a.created_at} /></Td>
                <Td><Badge status={a.decision === "approved" ? "paid" : "exception"} label={a.decision} /></Td>
                <Td>{a.approver_label}</Td>
                <Td><Addr value={a.recipient_address} /></Td>
                <Td><Money value={a.amount} /></Td>
                <Td className="text-zinc-600">{a.note ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Audit history">
          <ul className="space-y-2 text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex gap-3"><span className="w-36 shrink-0 text-zinc-500"><DateTime value={a.occurred_at} /></span><span>{a.summary} <span className="text-zinc-500">by {a.actor_label}</span></span></li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
