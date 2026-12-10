/** Provider-neutral assistant contract. Providers answer questions using ONLY the read-only tools in tools.ts. */
import type { ToolContext } from "./tools";

export interface ToolCallRecord {
  name: string;
  input: unknown;
  ok: boolean;
}

export interface AssistantAnswer {
  /** Plain text; paragraphs separated by blank lines, list items start with "- ". */
  text: string;
  links: { label: string; href: string }[];
  toolCalls: ToolCallRecord[];
  provider: "rules" | "claude" | "groq";
  model?: string;
  /** Shown to the user, e.g. why the rules engine answered instead of Claude. */
  notice?: string;
}

export interface AssistantProvider {
  readonly name: "rules" | "claude" | "groq";
  answer(question: string, ctx: ToolContext): Promise<AssistantAnswer>;
}
