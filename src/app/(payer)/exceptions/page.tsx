import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Badge, Card, DateTime, DemoTag, Help, PageHeader, Stat, Table, Td, humanize } from "@/components/ui";
import { loadDemoScenariosAction, scanAevumAction } from "@/app/actions";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listExceptions } from "@/features/exceptions/service";
import { demoScenariosLoaded } from "@/features/demo/scenarios";

/** "Scan Aevum now" can page through many 1,000-block log windows. */
export const maxDuration = 60;

const FILTERS = [
  { key: "open", label: "Needs attention" },
  { key: "resolved", label: "Resolved" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
] as const;

export default async function ExceptionsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show = "open" } = await searchParams;
  const d = await db();
  const actor = await payerActor();
  const all = await listExceptions(d, actor.workspaceId ?? null);
  const rows = show === "all" ? all : show === "open"
    ? all.filter((e) => !["resolved", "closed"].includes(e.status))
    : all.filter((e) => e.status === show);
  const open = all.filter((e) => !["resolved", "closed"].includes(e.status));
  const demoLoaded = actor.isDemo ? await demoScenariosLoaded(d) : false;

  return (
    <>
      <PageHeader
        eyebrow="Controls"
        title="Exception centre"
        subtitle="Anything that doesn't reconcile cleanly lands here, with the on-chain evidence and a recommended next step. Exceptions are opened by the system from evidence, never by hand."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Needs attention" value={open.length} tone={open.length ? "bad" : "good"} hint="Open, investigating or awaiting action" />
        <Stat label="Critical / high" value={open.filter((e) => e.severity === "critical" || e.severity === "high").length} tone="warn" hint="Of those needing attention" />
        <Stat label="Resolved" value={all.filter((e) => e.status === "resolved").length} hint="Human decision recorded" />
        <Stat label="Closed" value={all.filter((e) => e.status === "closed").length} hint="Finished, kept for audit" />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="Scan Aevum for missed payments" description="Reads tUSD8 Transfer logs into your registered supplier wallets. Finds payments whose hash never reached SettleDesk (sync failures) and money from unknown payers (unmatched). Read-only: it never sends anything.">
          <ActionForm action={scanAevumAction} submit="Scan Aevum now" variant="action" className="grid gap-2" />
        </Card>
        {actor.isDemo && <Card title="Demo exception scenarios" description="Loads labelled DEMO fixtures for overpayment, partial, duplicate, wrong recipient, failed, sync failure and unmatched. They run through the real reconciliation engine against a simulated chain, and are marked Demo everywhere.">
          {demoLoaded
            ? <p className="text-sm text-muted">Demo scenarios are loaded. Look for the <DemoTag /> tag.</p>
            : <ActionForm action={loadDemoScenariosAction} submit="Load demo scenarios" variant="secondary" className="grid gap-2" />}
        </Card>}
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link key={f.key} href={`/exceptions?show=${f.key}`}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium ring-1 ring-inset ${show === f.key ? "bg-ink text-white ring-ink" : "bg-white text-text ring-black/10 hover:bg-canvas"}`}>
            {f.label}
          </Link>
        ))}
      </div>

      <Card>
        <Table head={["Ref", "Severity", "Type", "What happened", "Invoice", "Status", "Opened"]}
          empty={show === "open" ? "Nothing needs attention. Every payment reconciled cleanly." : "No exceptions in this view."}>
          {rows.map((e) => (
            <tr key={e.id} className="hover:bg-canvas">
              <Td><Link href={`/exceptions/${e.reference}`} className="font-mono text-[12.5px] font-medium text-action hover:underline">{e.reference}</Link></Td>
              <Td><Badge status={e.severity} /></Td>
              <Td className="whitespace-nowrap">{humanize(e.type)}</Td>
              <Td>
                <Link href={`/exceptions/${e.reference}`} className="font-medium hover:underline">{e.title}</Link>{e.is_demo && <DemoTag />}
                <div className="mt-0.5 line-clamp-1 max-w-xl text-xs text-muted">{e.recommended_action}</div>
              </Td>
              <Td>{e.invoice_id ? <Link href={`/invoices/${e.invoice_id}`} className="hover:underline">{e.invoice_reference}</Link> : <span className="text-faint">{e.supplier_name ?? "—"}</span>}</Td>
              <Td><Badge status={e.status} /></Td>
              <Td className="whitespace-nowrap"><DateTime value={e.created_at} /></Td>
            </tr>
          ))}
        </Table>
      </Card>

      <div className="mt-6">
        <Help title="How exceptions work">
          Reconciliation opens an exception whenever chain evidence doesn't match the approved invoice: too little, too much, twice, to the wrong wallet, a reverted
          transaction, a transaction that can't be found, or money nobody can explain. The same evidence never opens two exceptions. Resolving one records a human
          decision with a note; it never moves money or edits the evidence. Overpayment, duplicate, wrong-recipient and unmatched exceptions block an invoice from
          counting as paid, so only an approver can resolve them.
        </Help>
      </div>
    </>
  );
}
