/**
 * Optional Groq provider (OpenAI-compatible chat completions with tool calling), over the SAME read-only tools.
 * Plain fetch, no SDK dependency. Enabled by GROQ_API_KEY. Any failure falls back to the rules engine (index.ts).
 */
import { TOOLS, runTool, type ToolContext } from "./tools";
import type { AssistantAnswer, AssistantProvider, ToolCallRecord } from "./types";
import { SYSTEM_PROMPT } from "./prompt";

export const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";
const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const MAX_TOOL_ROUNDS = 6;
const TIMEOUT_MS = 25_000;

interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string } }
type Msg =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; name: string; content: string };

export class GroqError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const tools = TOOLS.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.inputSchema } }));

export class GroqProvider implements AssistantProvider {
  readonly name = "groq" as const;
  constructor(
    readonly model: string = process.env.ASSISTANT_MODEL || GROQ_DEFAULT_MODEL,
    private apiKey: string | undefined = process.env.GROQ_API_KEY,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async answer(question: string, ctx: ToolContext): Promise<AssistantAnswer> {
    if (!this.apiKey) throw new GroqError(401, "GROQ_API_KEY is not set");
    const calls: ToolCallRecord[] = [];
    const messages: Msg[] = [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: question }];

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const res = await this.fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model: this.model, messages, tools, tool_choice: "auto", temperature: 0.2, max_completion_tokens: 2048 }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new GroqError(res.status, `Groq returned HTTP ${res.status}`);
      const body = (await res.json()) as { model?: string; choices?: { finish_reason?: string; message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
      const choice = body.choices?.[0];
      const msg = choice?.message;
      if (!msg) throw new GroqError(502, "Groq returned no message");

      const toolCalls = msg.tool_calls ?? [];
      if (toolCalls.length === 0) {
        return {
          text: (msg.content ?? "").trim() || "I couldn't produce an answer.",
          links: [], toolCalls: calls, provider: "groq", model: body.model ?? this.model,
          notice: choice?.finish_reason === "length" ? "The answer was cut off at the length limit." : undefined,
        };
      }

      messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: toolCalls });
      for (const tc of toolCalls) {
        let input: unknown;
        try { input = JSON.parse(tc.function.arguments || "{}"); } catch { input = undefined; }
        const r = input === undefined
          ? { ok: false, result: { error: "Arguments were not valid JSON." } }
          : await runTool(ctx, tc.function.name, input); // runTool validates input against the tool's schema
        calls.push({ name: tc.function.name, input, ok: r.ok });
        messages.push({ role: "tool", tool_call_id: tc.id, name: tc.function.name, content: JSON.stringify(r.result) });
      }
    }
    throw new GroqError(500, "Too many tool rounds");
  }
}
