import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Addr, Badge, ButtonLink, Card, DateTime, DemoTag, Field, KV, Money, PageHeader, Stepper, Table, Td, TxLink, humanize } from "@/components/ui";
import { invoiceSteps } from "@/features/invoices/steps";
import { approveInvoiceAction, cancelInvoiceAction, rejectInvoiceAction, submitInvoiceAction } from "@/app/actions";
import { canApprove } from "@/lib/actor";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { currentApproval, getInvoice, listApprovals, outstanding } from "@/features/invoices/service";
import { activeWallet } from "@/features/suppliers/service";
import { listAttempts } from "@/features/payments/queries";
import { listAudit } from "@/features/audit/service";
import { listExceptions } from "@/features/exceptions/service";


export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await db();
  const actor = await currentActor();
  const inv = await getInvoice(q, id, actor.workspaceId ?? null);
  if (!inv) notFound();
  const [approvals, approval, wallet, attempts, audit, exceptions] = await Promise.all([
    listApprovals(q, id), currentApproval(q, id), activeWallet(q, inv.supplier_id), listAttempts(q, inv.workspace_id, { invoiceId: id }), listAudit(q, null, { entityIds: [id] }),
    listExceptions(q, inv.workspace_id, { invoiceId: id }),
  ]);
  const owed = outstanding(inv);
  const payable = ["approved", "partially_paid"].includes(inv.status) && owed > 0n;

  return (
    <>
      <PageHeader
        eyebrow="Invoice"
        title={inv.reference}
        subtitle={<><Link className="hover:underline" href={`/suppliers/${inv.supplier_id}`}>{inv.supplier_name}</Link> · {inv.supplier_reference} {inv.is_demo && <DemoTag />}</>}
        actions={<Badge status={inv.status} />}
      />

      <Card className="mb-6">
        <Stepper steps={invoiceSteps(inv, approvals, attempts)} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Obligation" className="lg:col-span-2">
          <div className="mb-5 grid grid-cols-3 gap-4">
            <div><div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Amount</div><div className="mt-1 font-display text-[24px] font-medium"><Money value={inv.amount} /></div></div>
            <div><div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Verified settled</div><div className="mt-1 font-display text-[24px] font-medium text-pos"><Money value={inv.settled_amount} /></div></div>
            <div><div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Outstanding</div><div className="mt-1 font-display text-[24px] font-medium"><Money value={owed} /></div></div>
          </div>
          <KV items={[
            ["Due date", inv.due_date ?? "—"],
            ["Description", inv.description ?? "—"],
            ["Supporting document", inv.document_name ?? "—"],
            ["Token", <span key="t">tUSD8 · <Addr value={inv.token_address} /></span>],
            ["Network", `QDay Aevum Testnet (chain ${inv.chain_id})`],
            ["Approved recipient", approval ? <Addr key="r" value={approval.recipient_address} full demo={inv.is_demo} /> : <span className="text-muted">Not approved yet</span>],
            ["Supplier's current wallet", wallet ? <Addr key="w" value={wallet.address} full demo={inv.is_demo} /> : <span className="text-warn">None registered</span>],
          ]} />
        </Card>

        <Card title="Next step" description="The one thing to do now" className="ring-action/25">
          {inv.status === "draft" && (
            <div className="space-y-4">
              <p className="text-sm text-muted">Draft. Submit it when the details are checked.</p>
              <ActionForm action={submitInvoiceAction} submit="Submit for approval" hidden={{ id }} />
            </div>
          )}
          {inv.status === "awaiting_approval" && canApprove(actor) && inv.created_by === actor.id && (
            <div className="space-y-2 text-sm">
              <p className="font-medium text-ink">You created this invoice, so you can&apos;t approve it.</p>
              <p className="text-muted">Maker-checker: a different approver must review it.{actor.isDemo ? " In the demo, create invoices as Maya (operator) and approve them as Daniel." : ""}</p>
            </div>
          )}
          {inv.status === "awaiting_approval" && !(canApprove(actor) && inv.created_by === actor.id) && (canApprove(actor) ? (
            <div className="space-y-5">
              <div className="rounded-md bg-canvas p-3 text-sm">
                You are approving payment of <b><Money value={inv.amount} /></b> to{" "}
                {wallet ? <Addr value={wallet.address} full demo={inv.is_demo} /> : <b className="text-neg">no wallet</b>}.
              </div>
              <ActionForm action={approveInvoiceAction} submit="Approve payment" hidden={{ id }}>
                <Field label="Approval note" name="note" placeholder="Matches PO and goods receipt" />
              </ActionForm>
              <details>
                <summary className="cursor-pointer text-sm text-muted">Reject…</summary>
                <div className="mt-2"><ActionForm action={rejectInvoiceAction} submit="Return to draft" variant="secondary" hidden={{ id }}>
                  <Field label="Reason" name="note" required />
                </ActionForm></div>
              </details>
            </div>
          ) : (
            <p className="text-sm text-muted">Waiting for an approver.{actor.isDemo ? " In the demo, open your name (top right) and switch to Daniel (Approver) to review it." : " Anyone with the approver role, other than the person who created it, can approve it."}</p>
          ))}
          {payable && (
            <div className="space-y-3">
              <p className="text-sm text-muted">Approved. Pay <b><Money value={owed} /></b> from a connected wallet.</p>
              <ButtonLink variant="action" href={`/invoices/${id}/pay`}>Review &amp; pay →</ButtonLink>
            </div>
          )}
          {inv.status === "awaiting_payment" && <p className="text-sm text-muted">A payment was submitted. SettleDesk is verifying it on Aevum.</p>}
          {inv.status === "paid" && <p className="text-sm text-pos">Settled. Verified on-chain and reconciled.</p>}
          {inv.status === "exception" && <p className="text-sm text-neg">A payment exception needs review. <Link className="underline" href="/exceptions">Exception centre</Link></p>}
          {inv.status === "cancelled" && <p className="text-sm text-muted">Cancelled.</p>}
          {!["paid", "cancelled"].includes(inv.status) && BigInt(inv.settled_amount) === 0n && (
            <details className="mt-6 border-t border-line pt-4">
              <summary className="cursor-pointer text-xs text-muted">Cancel invoice…</summary>
              <div className="mt-2"><ActionForm action={cancelInvoiceAction} submit="Cancel invoice" variant="danger" hidden={{ id }}>
                <Field label="Reason" name="reason" required />
              </ActionForm></div>
            </details>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6">
        {exceptions.length > 0 && (
          <Card title="Exceptions" description="Raised by reconciliation from chain evidence. Open ones need a human decision in the Exception centre.">
            <Table head={["Ref", "Type", "What happened", "Status"]}>
              {exceptions.map((e) => (
                <tr key={e.id}>
                  <Td><Link href={`/exceptions/${e.reference}`} className="font-mono text-[12.5px] font-medium text-action hover:underline">{e.reference}</Link></Td>
                  <Td className="whitespace-nowrap">{humanize(e.type)}</Td>
                  <Td>{e.title}</Td>
                  <Td><Badge status={e.status} /></Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        <Card title="Payments">
          <Table head={["When", "Amount", "From", "To", "Transaction", "Status"]} empty="No payment attempts.">
            {attempts.map((a) => (
              <tr key={a.id}>
                <Td><DateTime value={a.created_at} /></Td>
                <Td><Money value={a.amount} /></Td>
                <Td><Addr value={a.payer_address} demo={inv.is_demo} /></Td>
                <Td><Addr value={a.recipient_address} demo={inv.is_demo} /></Td>
                <Td><TxLink hash={a.tx_hash} demo={inv.is_demo} /></Td>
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
                <Td><Addr value={a.recipient_address} demo={inv.is_demo} /></Td>
                <Td><Money value={a.amount} /></Td>
                <Td className="text-muted">{a.note ?? "—"}</Td>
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
    </>
  );
}
