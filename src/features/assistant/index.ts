/**
 * Assistant entry point. Picks the provider and falls back to the deterministic rules engine whenever
 * Claude is not configured or fails, so the assistant always answers.
 *   ASSISTANT_PROVIDER = "rules" | "groq" | "claude"
 *     default: groq if GROQ_API_KEY is set, else claude if ANTHROPIC_API_KEY is set, else rules
 *   ASSISTANT_MODEL    = model id for the chosen provider (groq: openai/gpt-oss-120b, claude: claude-opus-5-5)
 */
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeProvider, AssistantRefusal } from "./claude";
import { ACTION, RulesProvider, TX } from "./rules";
import { GroqError, GroqProvider } from "./groq";
import type { ToolContext } from "./tools";
import type { AssistantAnswer, AssistantProvider } from "./types";

export type { AssistantAnswer } from "./types";

export function configuredProvider(): "rules" | "claude" | "groq" {
  const p = process.env.ASSISTANT_PROVIDER;
  if (p === "rules" || p === "claude" || p === "groq") return p;
  if (process.env.GROQ_API_KEY) return "groq";
  return process.env.ANTHROPIC_API_KEY ? "claude" : "rules";
}

function defaultProvider(): AssistantProvider {
  const p = configuredProvider();
  return p === "groq" ? new GroqProvider() : p === "claude" ? new ClaudeProvider() : new RulesProvider();
}

/** LLMs often emit typographic hyphens and narrow spaces; normalise so references read and link like the records. */
export function normaliseText(t: string): string {
  return t.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u00a0\u202f\u2007\u2009]/g, " ");
}

/** Turns references mentioned in an answer into links, so every claim can be checked in one click. */
async function linkReferences(ctx: ToolContext, a: AssistantAnswer): Promise<AssistantAnswer> {
  const have = new Set(a.links.map((l) => l.href));
  const links = [...a.links];
  const add = (label: string, href: string) => { if (!have.has(href) && links.length < 10) { have.add(href); links.push({ label, href }); } };
  const inv = await ctx.q.query<{ id: string; reference: string }>(
    `select id, reference from invoices where position(upper(reference) in upper($1)) > 0 and ($2::uuid is null or workspace_id = $2)
     order by length(reference) desc limit 8`, [a.text, ctx.ws]);
  for (const i of inv) add(i.reference, `/invoices/${i.id}`);
  for (const r of new Set((a.text.match(/\bEXC-\d{3,}\b/gi) ?? []).map((x) => x.toUpperCase()))) add(r, `/exceptions/${r}`);
  return { ...a, links };
}

export async function askAssistant(question: string, ctx: ToolContext, provider: AssistantProvider = defaultProvider()): Promise<AssistantAnswer> {
  const q = question.trim().slice(0, 1000);
  // Guardrails: action requests and transaction checks never reach an LLM. Refusals are fixed text, and chain
  // evidence is reported exactly as the verifier returned it (an LLM paraphrased it and invented next steps).
  if (provider.name === "rules" || ACTION.test(q) || TX.test(q)) return new RulesProvider().answer(q, ctx);
  try {
    const a = await provider.answer(q, ctx);
    return await linkReferences(ctx, { ...a, text: normaliseText(a.text) });
  } catch (e) {
    const why = e instanceof GroqError
      ? (e.status === 401 ? "the Groq API key is missing or was rejected" : e.status === 429 ? "Groq's rate limit was reached" : `Groq returned an error (${e.status})`)
      : e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "the AI provider timed out"
      : e instanceof AssistantRefusal ? "Claude declined this request"
      : e instanceof Anthropic.AuthenticationError ? "the Claude API key was rejected"
      : e instanceof Anthropic.RateLimitError ? "Claude is rate-limited right now"
      : e instanceof Anthropic.APIConnectionError ? "Claude could not be reached"
      : e instanceof Anthropic.APIError ? `Claude returned an error (${e.status})`
      : "the AI provider failed";
    console.error(`[assistant] ${provider.name} provider failed; using rules`, e instanceof Error ? e.message : e);
    const fallback = await new RulesProvider().answer(q, ctx);
    return { ...fallback, notice: `Answered by the built-in rules engine because ${why}.` };
  }
}
