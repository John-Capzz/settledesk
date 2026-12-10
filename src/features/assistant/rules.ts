/**
 * Deterministic assistant: works with no AI key and no network to an LLM. Recognises invoice and exception
 * references, transaction hashes and a few topics, calls the same read-only tools, and writes the answer from
 * templates. It refuses requests to take actions and points to where a human does them.
 */
import { listInvoices } from "@/features/invoices/service";
import { TOOLS, runTool, type ToolContext } from "./tools";
import type { AssistantAnswer, AssistantProvider, ToolCallRecord } from "./types";

/** Requests to DO something (pay, approve, mark paid…). Answered deterministically by every provider. */
export const ACTION = /^\s*(please\s+|can you\s+|could you\s+|go ahead and\s+)?(pay|approve|reject|refund|cancel|resolve|close|send|transfer|mark|change|update|delete|register|retry|re-?send)\b|\bmark\b.*\bpaid\b|\b(change|update|replace)\b.*\bwallet\b/i;
/** A transaction hash: the rules engine reports the verifier's evidence verbatim, so every provider routes these to it. */
export const TX = /0x[0-9a-fA-F]{64}/;
const EXC = /\bEXC-\d{3,}\b/i;

type Obj = Record<string, any>;

export const EXAMPLES = [
  "Why isn't INV-2026-001 reconciled?",
  "What needs attention right now?",
  "Which invoices are waiting for approval?",
  "How much do we still owe suppliers?",
];

function lines(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join("\n\n");
}

export class RulesProvider implements AssistantProvider {
  readonly name = "rules" as const;

  async answer(question: string, ctx: ToolContext): Promise<AssistantAnswer> {
    const calls: ToolCallRecord[] = [];
    const call = async (name: string, input: unknown = {}) => {
      const r = await runTool(ctx, name, input);
      calls.push({ name, input, ok: r.ok });
      return r.result as Obj;
    };
    const out = (text: string, links: AssistantAnswer["links"] = []): AssistantAnswer => ({ text, links, toolCalls: calls, provider: "rules" });
    const q = question.trim();

    if (ACTION.test(q)) {
      return out(lines(
        "I can't do that. The assistant is read-only: it never pays, approves, rejects, changes wallets, resolves exceptions, refunds or marks anything paid.",
        "Those actions need a person with the right role, in the app:",
        "- Pay: open the invoice and use Review & pay (signed in your own wallet).\n- Approve or reject: an approver, on the invoice page.\n- Change a supplier wallet: an approver, on the supplier page.\n- Resolve an exception: in the Exception centre, with a written note.",
        "I can explain where any invoice, payment or exception stands. Try: \"Why isn't INV-2026-001 reconciled?\"",
      ), [{ label: "Invoices", href: "/invoices" }, { label: "Exception centre", href: "/exceptions" }]);
    }

    const tx = q.match(TX)?.[0];
    if (tx) {
      const r = await call("verify_transaction", { tx_hash: tx });
      if (typeof r.chain === "string") return out(lines(`Transaction ${tx}`, r.chain, r.settledesk?.invoice && `SettleDesk links it to ${r.settledesk.invoice} (attempt ${r.settledesk.attempt_status}).`));
      const c = r.chain as Obj;
      const status: Record<string, string> = {
        confirmed: `confirmed on Aevum at block ${c.block} with ${c.confirmations} confirmations`,
        confirming: `in a block (${c.block}) but only ${c.confirmations} confirmation(s) so far; not final yet`,
        reverted: "reverted on-chain: no tUSD8 moved",
        pending: "pending: seen but not yet in a block. Unknown, not failed",
        not_found: "not found on Aevum. Unknown, not failed: it may not be broadcast or may still propagate",
        wrong_chain: "not checked: the RPC is not Aevum Testnet",
        rpc_error: `unknown: Aevum could not be reached reliably (${c.error ?? "RPC error"})`,
      };
      const transfers = (c.tusd8_transfers as Obj[]) ?? [];
      return out(lines(
        `Transaction ${tx} is ${status[c.status] ?? c.status}.`,
        transfers.length ? "tUSD8 transfers in this transaction:\n" + transfers.map((t) => `- ${t.amount} from ${t.from} to ${t.to}`).join("\n") : c.status === "confirmed" && "It contains no tUSD8 Transfer events, so it is not a tUSD8 payment.",
        typeof r.settledesk === "string" ? r.settledesk : `SettleDesk links it to invoice ${r.settledesk.invoice} (payment attempt ${String(r.settledesk.attempt_status).replace(/_/g, " ")}).`,
      ), [{ label: "Open in Aevum explorer", href: `https://explorer-test.qday.info/tx/${tx}` }]);
    }

    const exc = q.match(EXC)?.[0];
    if (exc) {
      const r = await call("get_exception", { reference: exc.toUpperCase() });
      if (!r.found) return out(`There is no exception ${exc.toUpperCase()}.`, [{ label: "Exception centre", href: "/exceptions" }]);
      const e = r.exception as Obj;
      return out(lines(
        `${e.reference}: ${e.title}${e.demo ? " (demo data)" : ""}. Status: ${String(e.status).replace(/_/g, " ")}, ${e.severity} severity.`,
        e.description,
        `Recommended action: ${e.recommended_action}`,
        e.needs_approver_to_resolve && "Because it affects whether the invoice counts as paid, only an approver can resolve it, with a written note.",
        e.resolution && `Resolution recorded: ${e.resolution}`,
      ), [{ label: `Open ${e.reference}`, href: e.link }]);
    }

    // Invoice references: match against real references rather than guessing a format.
    const invoices = await listInvoices(ctx.q, ctx.ws);
    const ref = invoices.map((i) => i.reference).sort((a, b) => b.length - a.length).find((r) => q.toLowerCase().includes(r.toLowerCase()));
    const refLike = q.match(/\b[A-Z]{2,}[-/]?\d[\w-]*\b/i)?.[0];
    if (ref || (refLike && /inv|invoice/i.test(q))) {
      const r = await call("get_invoice", { reference: ref ?? refLike });
      if (!r.found) return out(`I couldn't find an invoice with reference ${refLike}. References are matched exactly (case-insensitive).`, [{ label: "All invoices", href: "/invoices" }]);
      const inv = r.invoice as Obj;
      const exceptions = (r.exceptions as Obj[]).filter((e) => ["open", "investigating", "awaiting_action"].includes(e.status));
      const attempts = r.payment_attempts as Obj[];
      return out(lines(
        r.diagnosis.summary,
        `Next step: ${r.diagnosis.nextStep}`,
        `Invoice: ${inv.amount} to ${inv.supplier}; verified settled ${inv.verified_settled}; outstanding ${inv.outstanding}.${inv.demo ? " This is demo data." : ""}`,
        attempts.length > 0 && "Payment attempts (newest first):\n" + attempts.slice(0, 5).map((a) => `- ${a.amount}: ${String(a.status).replace(/_/g, " ")}${a.reconciliation ? `, reconciled as ${a.reconciliation}` : ""}${a.tx_hash ? ` (tx ${a.tx_hash.slice(0, 10)}…)` : ""}`).join("\n"),
        exceptions.length > 0 && "Open exceptions:\n" + exceptions.map((e) => `- ${e.reference}: ${e.title}`).join("\n"),
      ), [{ label: `Open ${inv.reference}`, href: inv.link }, ...exceptions.map((e) => ({ label: e.reference as string, href: e.link as string }))]);
    }

    if (/exception|attention|problem|issue|wrong|mismatch|flag/i.test(q)) {
      const r = await call("list_exceptions", { status: "open" });
      if (!r.count) return out("Nothing needs attention: there are no open exceptions. Every verified payment reconciled cleanly or its exception was resolved.", [{ label: "Exception centre", href: "/exceptions" }]);
      const ex = r.exceptions as Obj[];
      return out(lines(
        `${r.count} exception(s) need a human decision, most severe first:`,
        ex.slice(0, 8).map((e) => `- ${e.reference} [${e.severity}] ${e.title}${e.demo ? " (demo)" : ""}`).join("\n"),
        ex.some((e) => e.needs_approver_to_resolve) && "Overpayment, duplicate, wrong-recipient and unmatched exceptions need an approver to resolve.",
      ), [{ label: "Exception centre", href: "/exceptions" }]);
    }

    if (/approv/i.test(q)) {
      const r = await call("list_invoices", { status: "awaiting_approval" });
      return out(r.count
        ? lines(`${r.count} invoice(s) are waiting for an approver:`, (r.invoices as Obj[]).map((i) => `- ${i.reference}: ${i.amount} to ${i.supplier}${i.demo ? " (demo)" : ""}`).join("\n"), "The approver must be a different person from whoever created the invoice.")
        : "No invoices are waiting for approval.", [{ label: "Invoices", href: "/invoices" }]);
    }

    if (/supplier|vendor|wallet/i.test(q)) {
      const r = (await call("list_suppliers")) as unknown as Obj[];
      return out(lines(`${r.length} supplier(s):`, r.map((s) => `- ${s.name}: ${s.open_invoices} open invoice(s), ${s.outstanding} outstanding, wallet ${s.wallet ?? "not registered"}${s.demo ? " (demo)" : ""}`).join("\n")), [{ label: "Suppliers", href: "/suppliers" }]);
    }

    if (/owe|outstanding|unpaid|open invoice|payable|due/i.test(q)) {
      const o = await call("get_overview");
      const r = await call("list_invoices", { status: "open" });
      return out(lines(
        `${o.payable} is still owed on submitted and approved invoices; ${o.settled} has been verified on Aevum and reconciled.`,
        r.count > 0 && "Open invoices:\n" + (r.invoices as Obj[]).slice(0, 10).map((i) => `- ${i.reference} (${String(i.status).replace(/_/g, " ")}): ${i.outstanding} of ${i.amount} outstanding${i.demo ? " (demo)" : ""}`).join("\n"),
        o.note,
      ), [{ label: "Invoices", href: "/invoices" }]);
    }

    const o = await call("get_overview");
    return out(lines(
      /summary|overview|status|how|what/i.test(q) ? "Here is where things stand:" : "I didn't recognise a specific invoice, exception or transaction in that question, so here is the overall picture:",
      `- Outstanding payable: ${o.payable}\n- Verified and reconciled: ${o.settled}\n- Invoices awaiting approval: ${o.awaitingApproval}\n- Payments awaiting confirmation: ${o.awaitingConfirmation}\n- Failed (reverted) payments: ${o.failedAttempts}; unknown (not found yet): ${o.unknownAttempts}\n- Open exceptions: ${o.openExceptions}`,
      o.note,
      `You can ask about a specific invoice (\"Why isn't INV-2026-001 reconciled?\"), an exception (\"Explain EXC-0001\") or paste a transaction hash.`,
    ), [{ label: "Dashboard", href: "/dashboard" }]);
  }
}

export const TOOL_NAMES = TOOLS.map((t) => t.name);
