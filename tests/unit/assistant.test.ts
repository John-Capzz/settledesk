/** LOCAL + SIMULATED: read-only assistant. Rules engine on demo data; Claude tool loop with a stubbed client (no network). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { createTestDb, type Db } from "@/lib/database/driver";
import { loadDemoScenarios } from "@/features/demo/scenarios";
import { RulesProvider } from "@/features/assistant/rules";
import { ClaudeProvider } from "@/features/assistant/claude";
import { askAssistant } from "@/features/assistant";
import { TOOLS, runTool } from "@/features/assistant/tools";

let db: Db;
beforeAll(async () => { db = await createTestDb(); await loadDemoScenarios(db); });
afterAll(async () => { await db.close(); });

const rules = new RulesProvider();
const ctx = () => ({ q: db, ws: null });

describe("tool surface", () => {
  it("exposes only read tools", () => {
    expect(TOOLS.map((t) => t.name).sort()).toEqual(
      ["get_exception", "get_invoice", "get_overview", "list_exceptions", "list_invoices", "list_suppliers", "verify_transaction"]);
  });
  it("rejects invalid input as data, never throws", async () => {
    const r = await runTool(ctx(), "verify_transaction", { tx_hash: "nope" });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.result)).toMatch(/Invalid input/);
  });
  it("does not read the chain for synthetic demo hashes", async () => {
    const [a] = await db.query<{ tx_hash: string }>(`select tx_hash from payment_attempts where is_demo and tx_hash is not null limit 1`);
    const r = await runTool(ctx(), "verify_transaction", { tx_hash: a!.tx_hash });
    expect(JSON.stringify(r.result)).toMatch(/synthetic demo fixture/);
  });
});

describe("rules provider", () => {
  it("explains a partial payment with the outstanding amount and next step", async () => {
    const a = await rules.answer("Why isn't DEMO-PART-01 reconciled?", ctx());
    expect(a.text).toMatch(/partially paid/);
    expect(a.text).toMatch(/1\.20 tUSD8 is still outstanding/);
    expect(a.text).toMatch(/Next step:/);
    expect(a.links[0]?.href).toMatch(/^\/invoices\//);
  });
  it("explains a blocking exception and who can resolve it", async () => {
    const a = await rules.answer("what's going on with demo-ovr-01", ctx());
    expect(a.text).toMatch(/not counted as paid/);
    expect(a.text).toMatch(/approver/);
  });
  it("explains an exception by reference", async () => {
    const a = await rules.answer("Explain EXC-0001", ctx());
    expect(a.text).toMatch(/EXC-0001: Overpayment on DEMO-OVR-01 \(demo data\)/);
  });
  it("lists open exceptions", async () => {
    const a = await rules.answer("What needs attention right now?", ctx());
    expect(a.text).toMatch(/exception\(s\) need a human decision/);
  });
  it("refuses actions and points to the human workflow", async () => {
    for (const q of ["Pay DEMO-PART-01", "approve SZC-2026-118", "mark DEMO-OVR-01 as paid", "please change the wallet for Harbor"]) {
      const a = await rules.answer(q, ctx());
      expect(a.text, q).toMatch(/read-only/);
      expect(a.toolCalls, q).toHaveLength(0);
    }
  });
  it("does not treat a question about payment as an action", async () => {
    const a = await rules.answer("Why isn't DEMO-SYNC-01 paid?", ctx());
    expect(a.text).not.toMatch(/I can't do that/);
  });
});

/** Minimal stub of client.beta.messages.create that replays scripted responses and records requests. */
function stubClient(script: Array<Partial<Anthropic.Beta.BetaMessage>>) {
  const requests: any[] = [];
  const client = { beta: { messages: { create: async (req: any) => {
    requests.push(structuredClone(req));
    const next = script.shift();
    if (!next) throw new Error("script exhausted");
    return { model: "claude-opus-5-5", stop_reason: "end_turn", content: [], ...next };
  } } } } as unknown as Anthropic;
  return { client, requests };
}

describe("claude provider (stubbed, no network)", () => {
  it("runs the tool loop and returns the final text", async () => {
    const { client, requests } = stubClient([
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "get_invoice", input: { reference: "DEMO-PART-01" } } as any] },
      { stop_reason: "end_turn", content: [{ type: "text", text: "DEMO-PART-01 is partially paid (demo data)." } as any] },
    ]);
    const a = await new ClaudeProvider("claude-opus-5-5", client).answer("Why isn't DEMO-PART-01 reconciled?", ctx());
    expect(a.provider).toBe("claude");
    expect(a.text).toMatch(/partially paid/);
    expect(a.toolCalls).toEqual([{ name: "get_invoice", input: { reference: "DEMO-PART-01" }, ok: true }]);
    // Second request carries the tool result built from real records.
    const toolResult = requests[1].messages[2].content[0];
    expect(toolResult.type).toBe("tool_result");
    expect(toolResult.content).toMatch(/1\.20 tUSD8 is still outstanding/);
    // Only read-only tools are ever offered to the model.
    expect(requests[0].tools.map((t: any) => t.name)).not.toContain("approve_invoice");
    expect(requests[0].tools.every((t: any) => t.strict === true)).toBe(true);
  });

  it("falls back to the rules engine when Claude fails", async () => {
    const { client } = stubClient([]);
    const a = await askAssistant("Why isn't DEMO-PART-01 reconciled?", ctx(), new ClaudeProvider("claude-opus-5-5", client));
    expect(a.provider).toBe("rules");
    expect(a.notice).toMatch(/rules engine/);
    expect(a.text).toMatch(/partially paid/);
  });

  it("falls back when the model refuses", async () => {
    const { client } = stubClient([{ stop_reason: "refusal", content: [] }]);
    const a = await askAssistant("anything", ctx(), new ClaudeProvider("claude-opus-5-5", client));
    expect(a.notice).toMatch(/declined/);
  });

  it("links references mentioned in Claude's answer", async () => {
    const { client } = stubClient([{ stop_reason: "end_turn", content: [{ type: "text", text: "See DEMO-DUP-01 and EXC-0004." } as any] }]);
    const a = await askAssistant("duplicates?", ctx(), new ClaudeProvider("claude-opus-5-5", client));
    expect(a.links.map((l) => l.label)).toEqual(expect.arrayContaining(["DEMO-DUP-01", "EXC-0004"]));
  });
});

/** Scripted fetch for Groq's OpenAI-compatible endpoint; records request bodies. */
function stubFetch(script: Array<{ status?: number; body?: unknown }>) {
  const bodies: any[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    const next = script.shift();
    if (!next) throw new Error("script exhausted");
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, bodies };
}

describe("groq provider (stubbed fetch, no network)", () => {
  it("runs the tool loop with OpenAI-style tool calls", async () => {
    const { GroqProvider } = await import("@/features/assistant/groq");
    const { f, bodies } = stubFetch([
      { body: { model: "openai/gpt-oss-120b", choices: [{ finish_reason: "tool_calls", message: { content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "get_invoice", arguments: "{\"reference\":\"DEMO-PART-01\"}" } }] } }] } },
      { body: { model: "openai/gpt-oss-120b", choices: [{ finish_reason: "stop", message: { content: "DEMO-PART-01 is partially paid (demo data)." } }] } },
    ]);
    const a = await new GroqProvider("openai/gpt-oss-120b", "test-key", f).answer("Why isn't DEMO-PART-01 reconciled?", ctx());
    expect(a.provider).toBe("groq");
    expect(a.toolCalls).toEqual([{ name: "get_invoice", input: { reference: "DEMO-PART-01" }, ok: true }]);
    const toolMsg = bodies[1].messages.find((m: any) => m.role === "tool");
    expect(toolMsg.tool_call_id).toBe("call_1");
    expect(toolMsg.content).toMatch(/1\.20 tUSD8 is still outstanding/);
    expect(bodies[0].tools.map((t: any) => t.function.name)).toEqual(TOOLS.map((t) => t.name));
  });

  it("handles malformed tool arguments as a tool error, not a crash", async () => {
    const { GroqProvider } = await import("@/features/assistant/groq");
    const { f } = stubFetch([
      { body: { choices: [{ message: { tool_calls: [{ id: "c", type: "function", function: { name: "get_invoice", arguments: "{not json" } }] } }] } },
      { body: { choices: [{ message: { content: "Sorry." } }] } },
    ]);
    const a = await new GroqProvider("m", "k", f).answer("x", ctx());
    expect(a.toolCalls[0]?.ok).toBe(false);
  });

  it("falls back to rules on rate limit, with a clear notice", async () => {
    const { GroqProvider } = await import("@/features/assistant/groq");
    const { f } = stubFetch([{ status: 429 }]);
    const a = await askAssistant("Why isn't DEMO-PART-01 reconciled?", ctx(), new GroqProvider("m", "k", f));
    expect(a.provider).toBe("rules");
    expect(a.notice).toMatch(/Groq's rate limit/);
    expect(a.text).toMatch(/partially paid/);
  });
});

describe("action guardrail", () => {
  it("never sends an action request to an LLM provider", async () => {
    const { GroqProvider } = await import("@/features/assistant/groq");
    const { f, bodies } = stubFetch([]);
    const a = await askAssistant("Mark INV-2026-001 as paid", ctx(), new GroqProvider("m", "k", f));
    expect(bodies).toHaveLength(0);
    expect(a.provider).toBe("rules");
    expect(a.text).toMatch(/I can't do that\. The assistant is read-only/);
  });
});

describe("transaction guardrail", () => {
  it("answers tx-hash questions from the verifier, without an LLM", async () => {
    const { GroqProvider } = await import("@/features/assistant/groq");
    const { f, bodies } = stubFetch([]);
    const a = await askAssistant(`Check 0x${"ab".repeat(32)}`, ctx(), new GroqProvider("m", "k", f));
    expect(bodies).toHaveLength(0);
    expect(a.provider).toBe("rules");
  });
});

describe("LLM text normalisation", () => {
  it("links references written with typographic hyphens", async () => {
    const { client } = stubClient([{ stop_reason: "end_turn", content: [{ type: "text", text: "DEMO‑PART‑01 has 1.20 tUSD8 outstanding." } as any] }]);
    const a = await askAssistant("partial?", ctx(), new ClaudeProvider("claude-opus-5-5", client));
    expect(a.text).toContain("DEMO-PART-01 has 1.20 tUSD8");
    expect(a.links.map((l) => l.label)).toContain("DEMO-PART-01");
  });
});
