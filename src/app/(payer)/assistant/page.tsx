import Link from "next/link";
import type { ReactNode } from "react";
import { Card, Help, PageHeader, inputCls } from "@/components/ui";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { aevumClient } from "@/lib/chain/client";
import { askAssistant, configuredProvider } from "@/features/assistant";
import { EXAMPLES } from "@/features/assistant/rules";
import { DEFAULT_MODEL } from "@/features/assistant/claude";
import { GROQ_DEFAULT_MODEL } from "@/features/assistant/groq";

/** A Claude answer may take several tool rounds. */
export const maxDuration = 60;

const TOOL_LABEL: Record<string, string> = {
  get_overview: "Overview totals", get_invoice: "Invoice record", list_invoices: "Invoice list", list_exceptions: "Exception list",
  get_exception: "Exception record", list_suppliers: "Supplier list", verify_transaction: "Aevum transaction (live read)",
};

/** Plain-text answer → paragraphs and "- " lists. No HTML from the model is ever rendered. */
function AnswerText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  text.split(/\n{2,}/).forEach((para, i) => {
    const ls = para.split("\n");
    const items = ls.filter((l) => /^\s*[-•*]\s+/.test(l));
    const lead = ls.filter((l) => !/^\s*[-•*]\s+/.test(l)).join(" ").replace(/\*\*/g, "");
    if (lead) blocks.push(<p key={`p${i}`}>{lead}</p>);
    if (items.length) blocks.push(<ul key={`u${i}`} className="grid list-disc gap-1 pl-5">{items.map((l, j) => <li key={j}>{l.replace(/^\s*[-•*]\s+/, "").replace(/\*\*/g, "")}</li>)}</ul>);
  });
  return <div className="grid gap-3 text-[15px] leading-relaxed text-text">{blocks}</div>;
}

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const question = q.trim();
  const mode = configuredProvider();
  const answer = question ? await askAssistant(question, { q: await db(), ws: (await payerActor()).workspaceId ?? null, chain: aevumClient() }) : null;

  return (
    <>
      <PageHeader
        eyebrow="Read-only assistant"
        title="Ask SettleDesk"
        subtitle="Plain-language answers about invoices, payments and exceptions, built only from SettleDesk records and independent Aevum reads. It cannot pay, approve, change wallets or resolve anything."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid content-start gap-6">
          <Card>
            <form action="/assistant" className="flex flex-col gap-3 sm:flex-row">
              <input name="q" defaultValue={question} placeholder="e.g. Why isn't INV-2026-001 reconciled?" className={`${inputCls} py-2.5 text-[15px]`} autoFocus={!question} maxLength={1000} />
              <button className="shrink-0 rounded-full bg-action px-5 py-2.5 text-sm font-medium text-white hover:bg-action/90">Ask</button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {EXAMPLES.map((e) => (
                <Link key={e} prefetch={false} href={`/assistant?q=${encodeURIComponent(e)}`} className="rounded-full bg-canvas px-3 py-1 text-[13px] text-text ring-1 ring-inset ring-black/[0.06] hover:bg-action-tint hover:text-action">{e}</Link>
              ))}
            </div>
          </Card>

          {answer && (
            <Card title={<span className="text-muted">“{question}”</span>}>
              {answer.notice && <p className="mb-4 rounded-xl bg-warn-tint px-3 py-2 text-[13px] text-warn">{answer.notice}</p>}
              <AnswerText text={answer.text} />
              {answer.links.length > 0 && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {answer.links.map((l) => {
                    const external = l.href.startsWith("http");
                    return external
                      ? <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="rounded-full bg-action-tint px-3 py-1 text-[13px] font-medium text-action hover:underline">{l.label} ↗</a>
                      : <Link key={l.href} href={l.href} className="rounded-full bg-action-tint px-3 py-1 text-[13px] font-medium text-action hover:underline">{l.label} →</Link>;
                  })}
                </div>
              )}
              <div className="mt-5 border-t border-line pt-3 text-[12.5px] text-muted">
                <span className="font-medium text-text">{answer.provider === "claude" ? `Claude (${answer.model})` : answer.provider === "groq" ? `Groq (${answer.model})` : "Rules engine"}</span>
                {" · "}
                {answer.toolCalls.length
                  ? <>Looked at: {answer.toolCalls.map((c, i) => <span key={i}>{i > 0 && ", "}{TOOL_LABEL[c.name] ?? c.name}{c.input && typeof c.input === "object" && Object.values(c.input as object).filter((v) => typeof v === "string").length ? ` (${Object.values(c.input as object).filter((v) => typeof v === "string").join(", ")})` : ""}{!c.ok && " (failed)"}</span>)}</>
                  : "No records needed."}
                {" · read-only"}
              </div>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-6">
          <Card title="How it answers">
            <dl className="grid gap-3 text-sm">
              <div><dt className="font-medium">Engine</dt><dd className="text-muted">{mode === "groq"
                ? <>Groq ({process.env.ASSISTANT_MODEL || GROQ_DEFAULT_MODEL}) over read-only tools. Falls back to the rules engine if Groq is unavailable.</>
                : mode === "claude"
                ? <>Claude ({process.env.ASSISTANT_MODEL || DEFAULT_MODEL}) over read-only tools. Falls back to the rules engine if Claude is unavailable.</>
                : <>Built-in rules engine: deterministic, no AI key needed. Add <code className="rounded bg-canvas px-1 text-xs">GROQ_API_KEY</code> or <code className="rounded bg-canvas px-1 text-xs">ANTHROPIC_API_KEY</code> on the server to use an AI model.</>}</dd></div>
              <div><dt className="font-medium">Can</dt><dd className="text-muted">Explain an invoice&apos;s status and next step, list exceptions and what to do, summarise what is owed, check a transaction hash on Aevum.</dd></div>
              <div><dt className="font-medium">Cannot</dt><dd className="text-muted">Pay, approve, reject, change wallets, resolve exceptions, refund or mark anything paid. Those need a person with the right role.</dd></div>
            </dl>
          </Card>
          <Help title="Trust, but verify">
            Every answer lists the records it looked at, and references link to the underlying page. Pending or missing transactions are
            reported as unknown, never failed. Demo records are called out as demo data.
          </Help>
        </div>
      </div>
    </>
  );
}
