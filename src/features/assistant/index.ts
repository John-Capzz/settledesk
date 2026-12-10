/**
 * Assistant entry point. Picks the provider and falls back to the deterministic rules engine whenever
 * Claude is not configured or fails, so the assistant always answers.
 *   ASSISTANT_PROVIDER = "rules" | "claude"  (default: claude if ANTHROPIC_API_KEY is set, else rules)
 *   ASSISTANT_MODEL    = Claude model id     (default: claude-opus-5-5)
 */
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeProvider, AssistantRefusal } from "./claude";
import { RulesProvider } from "./rules";
import type { ToolContext } from "./tools";
import type { AssistantAnswer, AssistantProvider } from "./types";

export type { AssistantAnswer } from "./types";

export function configuredProvider(): "rules" | "claude" {
  const p = process.env.ASSISTANT_PROVIDER;
  if (p === "rules" || p === "claude") return p;
  return process.env.ANTHROPIC_API_KEY ? "claude" : "rules";
}

/** Turns references mentioned in an answer into links, so every claim can be checked in one click. */
async function linkReferences(ctx: ToolContext, a: AssistantAnswer): Promise<AssistantAnswer> {
  const have = new Set(a.links.map((l) => l.href));
  const links = [...a.links];
  const add = (label: string, href: string) => { if (!have.has(href) && links.length < 10) { have.add(href); links.push({ label, href }); } };
  const inv = await ctx.q.query<{ id: string; reference: string }>(
    `select id, reference from invoices where position(upper(reference) in upper($1)) > 0 order by length(reference) desc limit 8`, [a.text]);
  for (const i of inv) add(i.reference, `/invoices/${i.id}`);
  for (const r of new Set((a.text.match(/\bEXC-\d{3,}\b/gi) ?? []).map((x) => x.toUpperCase()))) add(r, `/exceptions/${r}`);
  return { ...a, links };
}

export async function askAssistant(question: string, ctx: ToolContext, provider: AssistantProvider = configuredProvider() === "claude" ? new ClaudeProvider() : new RulesProvider()): Promise<AssistantAnswer> {
  const q = question.trim().slice(0, 1000);
  if (provider.name === "rules") return provider.answer(q, ctx);
  try {
    return await linkReferences(ctx, await provider.answer(q, ctx));
  } catch (e) {
    const why = e instanceof AssistantRefusal ? "Claude declined this request"
      : e instanceof Anthropic.AuthenticationError ? "the Claude API key was rejected"
      : e instanceof Anthropic.RateLimitError ? "Claude is rate-limited right now"
      : e instanceof Anthropic.APIConnectionError ? "Claude could not be reached"
      : e instanceof Anthropic.APIError ? `Claude returned an error (${e.status})`
      : "Claude failed";
    console.error("[assistant] Claude provider failed; using rules", e instanceof Error ? e.message : e);
    const fallback = await new RulesProvider().answer(q, ctx);
    return { ...fallback, notice: `Answered by the built-in rules engine because ${why}.` };
  }
}
