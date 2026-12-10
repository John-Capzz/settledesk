import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/ActionForm";
import { Addr, Badge, Card, DateTime, DemoTag, Field, Help, KV, Money, PageHeader, TxLink, humanize, inputCls } from "@/components/ui";
import { addExceptionNoteAction, changeExceptionStatusAction } from "@/app/actions";
import { db } from "@/lib/database/db";
import { currentActor } from "@/lib/actor-server";
import { canApprove } from "@/lib/actor";
import { listAudit } from "@/features/audit/service";
import { getException, listNotes, TRANSITIONS } from "@/features/exceptions/service";
import { BLOCKING_EXCEPTIONS } from "@/features/reconciliation/engine";

const HASH = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** Evidence keys that hold tUSD8 base units (6 decimals), as written by reconciliation and the scanner. */
const AMOUNT_KEY = /^(amount|value|expected|received|applied|excess|outstanding|settled_before|settledBefore)$/;

/** Scalar evidence rendered as key/value rows; nested structures go to the raw view. */
function evidenceRows(ev: Record<string, unknown>, demo: boolean): [ReactNode, ReactNode][] {
  return Object.entries(ev)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
    .map(([k, v]) => {
      const s = String(v);
      const val = AMOUNT_KEY.test(k) && /^\d+$/.test(s) ? <Money value={s} /> : HASH.test(s) ? <TxLink hash={s} full demo={demo} /> : ADDRESS.test(s) ? <Addr value={s} full demo={demo} /> : <span className="break-all">{s}</span>;
      return [humanize(k.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()), val];
    });
}

export default async function ExceptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await db();
  const e = await getException(d, id);
  if (!e) notFound();
  const [notes, audit, actor] = await Promise.all([listNotes(d, e.id), listAudit(d, { entityIds: [e.id], limit: 50 }), currentActor()]);
  const next = TRANSITIONS[e.status];
  const blocking = BLOCKING_EXCEPTIONS.includes(e.type);
  const approverOnly = blocking && !canApprove(actor);
  const nested = Object.fromEntries(Object.entries(e.evidence ?? {}).filter(([, v]) => v && typeof v === "object"));

  return (
    <>
      <div className="mb-3 text-sm"><Link href="/exceptions" className="text-muted hover:text-text">← Exception centre</Link></div>
      <PageHeader
        eyebrow={`${e.reference} · ${humanize(e.type)}`}
        title={<>{e.title}{e.is_demo && <DemoTag />}</>}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2"><Badge status={e.severity} label={`${humanize(e.severity)} severity`} /><Badge status={e.status} /> opened <DateTime value={e.created_at} /></span>}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <Card title="What happened">
            <p className="text-sm leading-relaxed text-text">{e.description}</p>
            <div className="mt-4 rounded-xl bg-action-tint px-4 py-3 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-action">Recommended action</div>
              <p className="mt-1 text-text">{e.recommended_action}</p>
            </div>
            {e.resolution_notes && (
              <div className="mt-4 rounded-xl bg-pos-tint px-4 py-3 text-sm">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-pos">Resolution</div>
                <p className="mt-1 whitespace-pre-line text-text">{e.resolution_notes}</p>
              </div>
            )}
          </Card>

          <Card title="Linked records">
            <KV items={[
              ["Invoice", e.invoice_id ? <Link key="i" href={`/invoices/${e.invoice_id}`} className="font-medium text-action hover:underline">{e.invoice_reference}</Link> : <span key="i" className="text-faint">None: no invoice could be matched</span>],
              ["Supplier", e.supplier_id ? <Link key="s" href={`/suppliers/${e.supplier_id}`} className="hover:underline">{e.supplier_name}</Link> : <span key="s" className="text-faint">—</span>],
              ["Payment attempt", e.payment_attempt_id ? <Link key="p" href="/payments" className="hover:underline">View in Payments</Link> : <span key="p" className="text-faint">—</span>],
              ["Reconciliation", e.reconciliation_result_id ? <Link key="r" href="/reconciliation" className="hover:underline">View in Reconciliation</Link> : <span key="r" className="text-faint">—</span>],
            ]} />
          </Card>

          <Card title="Evidence" description={e.is_demo
            ? "Demo fixture evidence from a simulated chain. Not Aevum data; hashes are synthetic and not linked to the explorer."
            : "Captured from Aevum when the exception was opened. Evidence is never edited."}>
            <KV items={evidenceRows(e.evidence ?? {}, e.is_demo)} />
            {Object.keys(nested).length > 0 && (
              <details className="mt-4"><summary className="cursor-pointer text-xs text-muted">Full evidence (JSON)</summary>
                <pre className="mt-2 overflow-x-auto rounded-xl bg-canvas p-3 text-xs">{JSON.stringify(e.evidence, null, 2)}</pre>
              </details>
            )}
          </Card>

          <Card title="Notes and decisions">
            {notes.length === 0 ? <p className="text-sm text-muted">No notes yet.</p> : (
              <ol className="grid gap-4">
                {notes.map((n) => (
                  <li key={n.id} className="border-l-2 border-line pl-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span className="font-medium text-text">{n.author_label}</span> · <DateTime value={n.created_at} />
                      {n.status_to && <span className="inline-flex items-center gap-1"><Badge status={n.status_from ?? "open"} /> → <Badge status={n.status_to} /></span>}
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm">{n.body}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card title="Update status" description={next.length ? undefined : "This exception is closed. Its record is kept for audit."}>
            {next.length > 0 && (
              <ActionForm action={changeExceptionStatusAction} submit="Update status" hidden={{ id: e.id }}>
                <Field label="Move to">
                  <select name="to" className={inputCls} defaultValue={next[0]}>
                    {next.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                  </select>
                </Field>
                <Field label="Note" hint="Resolving or closing needs at least 10 characters explaining the decision.">
                  <textarea name="note" rows={4} className={inputCls} placeholder="e.g. Supplier confirmed the extra 0.40 will be credited against the next invoice." />
                </Field>
                {approverOnly && (next.includes("resolved") || next.includes("closed")) && (
                  <p className="rounded-xl bg-warn-tint px-3 py-2 text-xs text-warn">
                    You are signed in as {actor.label} ({actor.role}). This exception affects whether the invoice counts as paid, so only an approver can resolve or close it. {actor.isDemo ? "In the demo, open your name (top right) and switch to Daniel to try it." : "Ask someone with the approver role."}
                  </p>
                )}
              </ActionForm>
            )}
          </Card>

          <Card title="Add a note">
            <ActionForm action={addExceptionNoteAction} submit="Add note" variant="secondary" hidden={{ id: e.id }}>
              <Field label="Note"><textarea name="note" rows={3} className={inputCls} placeholder="What did you check, who did you contact?" /></Field>
            </ActionForm>
          </Card>

          <Card title="Audit history">
            {audit.length === 0 ? <p className="text-sm text-muted">No events.</p> : (
              <ol className="grid gap-3 text-sm">
                {audit.map((a) => (
                  <li key={a.id}>
                    <div className="text-xs text-muted"><DateTime value={a.occurred_at} /> · {a.actor_label}</div>
                    <div><code className="rounded bg-canvas px-1.5 py-0.5 text-xs">{a.action}</code> <span className="text-muted">{a.summary}</span></div>
                  </li>
                ))}
              </ol>
            )}
            <Link href="/audit" className="mt-3 inline-block text-xs text-action hover:underline">Full audit trail →</Link>
          </Card>

          <Help>
            Resolving records a decision. It does not refund, re-send or move tUSD8. Any money movement happens outside SettleDesk in the payer&apos;s own wallet
            {blocking ? ", and this exception type keeps the invoice from being marked paid until an approver resolves it." : "."}
          </Help>
        </div>
      </div>
    </>
  );
}
