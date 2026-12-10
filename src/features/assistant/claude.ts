/**
 * Optional Claude provider. A manual tool loop over the SAME read-only tools as the rules engine, executed
 * on this server against the app's database. Claude never receives a tool that can change anything.
 * Enabled only when ANTHROPIC_API_KEY (or ASSISTANT_PROVIDER=claude with other SDK credentials) is configured.
 */
import Anthropic from "@anthropic-ai/sdk";
import { TOOLS, runTool, type ToolContext } from "./tools";
import type { AssistantAnswer, AssistantProvider, ToolCallRecord } from "./types";
import { SYSTEM_PROMPT } from "./prompt";

export const DEFAULT_MODEL = "claude-opus-5-5";
const MAX_TOOL_ROUNDS = 6;



const tools: Anthropic.Beta.BetaTool[] = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  input_schema: t.inputSchema,
  strict: true,
}));

export class ClaudeProvider implements AssistantProvider {
  readonly name = "claude" as const;
  private client: Anthropic;
  constructor(readonly model: string = process.env.ASSISTANT_MODEL || DEFAULT_MODEL, client?: Anthropic) {
    this.client = client ?? new Anthropic();
  }

  async answer(question: string, ctx: ToolContext): Promise<AssistantAnswer> {
    const calls: ToolCallRecord[] = [];
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: question }];

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        tools,
        messages,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        // Server-side refusal fallback: a policy decline is re-run on a suitable model within the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });

      if (response.stop_reason === "refusal") throw new AssistantRefusal();
      if (response.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: response.content });
        continue;
      }

      const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
        const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n\n").trim();
        return {
          text: text || "I couldn't produce an answer.",
          links: [], toolCalls: calls, provider: "claude", model: response.model,
          notice: response.stop_reason === "max_tokens" ? "The answer was cut off at the length limit." : undefined,
        };
      }

      messages.push({ role: "assistant", content: response.content });
      // Run all tool calls of this turn, return every result in ONE user message.
      const results = await Promise.all(toolUses.map(async (tu): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        const r = await runTool(ctx, tu.name, tu.input);
        calls.push({ name: tu.name, input: tu.input, ok: r.ok });
        return { type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(r.result), is_error: !r.ok };
      }));
      messages.push({ role: "user", content: results });
    }
    throw new Error("Too many tool rounds");
  }
}

export class AssistantRefusal extends Error {
  constructor() { super("The model declined this request."); }
}
