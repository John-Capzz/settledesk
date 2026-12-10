import Link from "next/link";
import { Badge, btn, Card, DateTime, Eyebrow, Money, Stat } from "@/components/ui";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { getOverview } from "@/features/overview/service";
import { getJourney } from "@/features/overview/journey";
import { DEMO_GUIDE } from "@/features/overview/demo-guide";
import { StartTour } from "@/components/StartTour";
import { listAudit } from "@/features/audit/service";
import { workQueue, type QueueGroup } from "@/features/overview/queue";
import { ROLE_TITLE } from "@/lib/actor";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Dashboard" };

const DOT: Record<string, string> = {
  payment: "bg-action", reconciliation: "bg-pos", exception: "bg-neg", invoice: "bg-violet", supplier: "bg-warn",
};

export default async function DashboardPage() {
  const q = await db();
  const actor = await currentActor();
  const ws = actor.workspaceId ?? null;
  const [o, journey, recent, queue] = await Promise.all([getOverview(q, ws), getJourney(q, ws), listAudit(q, ws, { limit: 8 }), workQueue(q, actor)]);
  const next = journey.findIndex((s) => !s.done);
  const doneCount = journey.filter((s) => s.done).length;
  const first = (actor.name ?? actor.label).split(" ")[0];
  const pending = queue.reduce((n, g) => n + g.items.length, 0);

  return (
    <>
      {/* Hero */}
      <section className="sky relative mb-8 overflow-hidden rounded-[28px] px-8 pb-10 pt-12 text-white sm:px-12">
        <Eyebrow tone="light">{ROLE_TITLE[actor.role]} dashboard{actor.isDemo ? " · Demo" : ""}</Eyebrow>
        <h1 className="mt-4 max-w-3xl font-display text-[44px] font-medium leading-[1.04] tracking-[-0.03em] sm:text-[56px]">
          Good to see you, {first}.<br />
          <span className="italic text-white/80">{pending ? `${pending} item${pending === 1 ? "" : "s"} need${pending === 1 ? "s" : ""} you.` : "You're all caught up."}</span>
        </h1>
        <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-white/75">
          Approve supplier invoices, pay them in tUSD8 from your own wallet, and let SettleDesk independently confirm
          the chain settlement, match it to the invoice and flag anything that doesn&apos;t add up.
        </p>
        <form action="/assistant" className="glass mt-8 flex max-w-2xl items-center gap-2 rounded-2xl p-2 pl-4">
          <input name="q" placeholder="Ask SettleDesk: “Why isn't INV-2026-001 reconciled?”" className="min-w-0 flex-1 bg-transparent text-[15px] text-white placeholder:text-white/55 focus:outline-none" />
          <span className="hidden rounded-full bg-white/15 px-3 py-1 text-[12px] text-white/85 sm:inline">Read-only AI</span>
          <button aria-label="Ask" className="grid size-9 place-items-center rounded-full bg-action text-white shadow-[0_0_20px_rgb(6_102_235/0.6)]">→</button>
        </form>
      </section>

      {/* Work queue for this role */}
      <WorkQueue groups={queue} approver={actor.role === "approver"} />

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total payable" value={<Money value={o.payable} />} hint="Still owed on submitted & approved invoices" />
        <Stat label="Settled, verified" value={<Money value={o.settled} />} hint="Confirmed on Aevum and reconciled" tone="good" />
        <Stat label="Open invoices" value={o.outstandingInvoices} hint={`${o.awaitingApproval} waiting for approval`} />
        <Stat label="Open exceptions" value={o.openExceptions} tone={o.openExceptions ? "bad" : "default"} hint={<Link className="underline decoration-black/20 underline-offset-2" href="/exceptions">Go to exception centre</Link>} />
      </div>
      {o.demoRecords > 0 && <p className="mt-2 text-xs text-faint">Totals include {o.demoRecords} invoice(s) tagged Demo. Demo records are never presented as chain evidence.</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        {/* Guided demo (shared demo workspace) or getting started (own workspace) */}
        {actor.isDemo ? (
        <Card className="lg:col-span-3" title="Demo guide: pay a supplier in a few minutes"
          description="You're in the shared demo: Apex Imports pays GlobalParts Ltd. Records here are test data that other visitors can see. Follow these steps, or let the guided tour point the way."
          actions={<StartTour />}>
          <ol className="space-y-1" data-testid="demo-guide">
            {DEMO_GUIDE.map((s, i) => (
              <li key={s.key} className={`flex items-start gap-3 rounded-xl px-3 py-2.5 ${i === 0 ? "bg-action-tint/70 ring-1 ring-inset ring-action/20" : ""}`}>
                <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold ${i === 0 ? "bg-action text-white" : "bg-line text-muted"}`}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium text-text">{s.title}
                    {s.who !== "Either" && <span className="ml-2 rounded-full bg-line px-2 py-0.5 text-[11px] font-medium text-muted">as {s.who}</span>}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-muted">{s.detail}</div>
                </div>
                <Link href={s.href} className={i === 0 ? `${btn.action} shrink-0 !px-3.5 !py-1.5 !text-[13px]` : "shrink-0 pt-0.5 text-[12.5px] text-muted hover:text-action"}>{s.cta}{i === 0 ? " →" : ""}</Link>
              </li>
            ))}
          </ol>
          <p className="mt-4 border-t border-line pt-4 text-[13px] text-muted">
            Ready for your own? <Link href="/signup" className="font-medium text-action hover:underline">Sign up</Link> for a private workspace that starts empty.
          </p>
        </Card>
        ) : (
        <Card className="lg:col-span-3" title="Getting started"
          description={next === -1 ? "Complete. Every step is backed by real records." : `${doneCount} of ${journey.length} steps done. Next: ${journey[next]!.title.toLowerCase()}.`}
          actions={<span className="rounded-full bg-line px-2.5 py-1 text-[12px] font-medium tabular-nums text-muted">{doneCount}/{journey.length}</span>}>
          <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-action transition-all" style={{ width: `${(doneCount / journey.length) * 100}%` }} />
          </div>
          <ol className="space-y-1">
            {journey.map((s, i) => {
              const isNext = i === next;
              return (
                <li key={s.key} className={`flex items-start gap-3 rounded-xl px-3 py-2.5 ${isNext ? "bg-action-tint/70 ring-1 ring-inset ring-action/20" : ""}`}>
                  <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold ${
                    s.done ? "bg-pos text-white" : isNext ? "bg-action text-white" : "bg-line text-faint"}`}>{s.done ? "✓" : i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[14px] font-medium ${s.done ? "text-muted line-through decoration-black/15" : "text-text"}`}>{s.title}</div>
                    {(isNext || !s.done) && <div className="mt-0.5 text-[12.5px] text-muted">{s.detail}</div>}
                  </div>
                  {isNext ? <Link href={s.href} className={`${btn.action} shrink-0 !px-3.5 !py-1.5 !text-[13px]`}>{s.cta} →</Link>
                    : <Link href={s.href} className="shrink-0 pt-0.5 text-[12.5px] text-muted hover:text-action">{s.done ? "View" : s.cta}</Link>}
                </li>
              );
            })}
          </ol>
        </Card>
        )}

        <div className="grid gap-6 lg:col-span-2">
          <Card title="Payment states" description="Unknown is never shown as failed.">
            <dl className="space-y-3 text-sm">
              <Row label="Verifying on Aevum" value={o.awaitingConfirmation} dot="bg-action" />
              <Row label="Failed (receipt reverted)" value={o.failedAttempts} dot="bg-neg" />
              <Row label="Not found yet (unknown)" value={o.unknownAttempts} dot="bg-warn" />
            </dl>
            {o.reconciliation.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
                {o.reconciliation.map((r) => <Link key={r.outcome} href="/reconciliation"><Badge status={r.outcome} label={`${r.outcome.replace(/_/g, " ")} · ${r.n}`} /></Link>)}
              </div>
            )}
          </Card>
          <Card title="Recent activity" description="From the append-only audit trail" actions={<Link className="text-[13px] font-medium text-action" href="/audit">View all</Link>}>
            {recent.length === 0 ? <p className="text-sm text-muted">No activity yet. Start with step 1 of Getting started.</p> : (
              <ul className="divide-y divide-line">
                {recent.map((a) => (
                  <li key={a.id} className="flex gap-3 py-2.5 first:pt-0">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[a.action.split(".")[0]!] ?? "bg-faint"}`} />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-[13.5px] text-text">{a.summary}</div>
                      <div className="mt-0.5 text-[12px] text-faint"><DateTime value={a.occurred_at} /> · {a.actor_label.replace(/ \(.*\)/, "")}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ label, value, dot }: { label: string; value: number; dot: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="flex items-center gap-2 text-muted"><span className={`size-2 rounded-full ${dot}`} />{label}</dt>
      <dd className="font-display text-[18px] font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function WorkQueue({ groups, approver }: { groups: QueueGroup[]; approver: boolean }) {
  const shown = groups.filter((g) => g.items.length || g.key === "approve" || g.key === "pay");
  return (
    <div data-tour="work-queue" className={`mb-6 grid gap-4 ${shown.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {shown.map((g) => (
        <Card key={g.key} title={`${g.title}${g.items.length ? ` · ${g.items.length}` : ""}`} description={g.hint}>
          {g.items.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-canvas px-4 py-3 text-sm text-muted">
              <span>{approver ? "Nothing is waiting for your approval." : "Nothing is approved and waiting for payment."}</span>
              {!approver && <Link href="/invoices/new" className={`${btn.secondary} !py-1.5`}>New invoice</Link>}
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {g.items.map((it) => (
                <li key={it.id} className="flex items-center gap-3 py-2.5 first:pt-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[14px] font-medium text-ink">
                      <span className="font-mono text-[13px]">{it.reference}</span>
                      {it.is_demo && <span className="rounded-full bg-violet-tint px-1.5 text-[10.5px] font-semibold text-violet">DEMO</span>}
                      {it.mine && <span className="rounded-full bg-line px-1.5 text-[10.5px] font-semibold text-muted">YOURS</span>}
                    </div>
                    <div className="truncate text-[12.5px] text-muted">{it.supplier_name}</div>
                  </div>
                  <div className="text-right text-[13.5px] font-medium tabular-nums"><Money value={g.key === "pay" ? (BigInt(it.amount) - BigInt(it.settled_amount)).toString() : it.amount} /></div>
                  <Link href={g.key === "pay" ? `/invoices/${it.id}/pay` : `/invoices/${it.id}`}
                    className={`${g.key === "pay" || g.key === "approve" ? btn.action : btn.secondary} shrink-0 !px-3.5 !py-1.5 !text-[13px]`}>{g.cta}</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}
    </div>
  );
}
